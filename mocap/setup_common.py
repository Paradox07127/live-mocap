"""Downloads, the venv and the NVIDIA driver check that setup_mac.py and setup_windows.py share."""
import hashlib
import json
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

MIN_DRIVER = 580
CHUNK = 1 << 20


def fail(message):
    sys.exit(f'{Path(sys.argv[0]).stem}: {message}')


def fetch(url, dest, sha256=None):
    """url saved at dest through dest.part, checked against sha256 when given; an existing dest is kept."""
    if dest.exists():
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    part = dest.with_name(dest.name + '.part')
    print(f'downloading {url}', flush=True)
    try:
        with urllib.request.urlopen(url, timeout=60) as resp, open(part, 'wb') as f:
            total, done, shown, digest = int(resp.headers.get('Content-Length') or 0), 0, 0, hashlib.sha256()
            while chunk := resp.read(CHUNK):
                f.write(chunk)
                digest.update(chunk)
                done += len(chunk)
                if total and done - shown >= total // 10:
                    shown = done
                    print(f'  {done * 100 // total}% of {total / 1e9:.2f} GB', flush=True)
    except (urllib.error.URLError, OSError) as e:
        part.unlink(missing_ok=True)
        fail(f'could not download {url}: {e}')
    if total and done != total:
        part.unlink(missing_ok=True)
        fail(f'download of {url} ended after {done} of {total} bytes')
    if sha256 and digest.hexdigest() != sha256:
        part.unlink()
        fail(f'download of {url} has sha256 {digest.hexdigest()}, not {sha256}')
    part.replace(dest)


def hf_url(repo, revision, name):
    return f'https://huggingface.co/{repo}/resolve/{revision}/{name}'


def hf_files(repo, revision):
    """{name: sha256} of the Hugging Face repo's files at revision; None for a file outside LFS, which has none."""
    try:
        with urllib.request.urlopen(f'https://huggingface.co/api/models/{repo}/revision/{revision}?blobs=true', timeout=60) as resp:
            return {s['rfilename']: s.get('lfs', {}).get('sha256') for s in json.loads(resp.read())['siblings']}
    except (urllib.error.URLError, OSError, ValueError, KeyError) as e:
        fail(f'could not list the files of {repo}: {e}')


def fetch_hf(repo, revision, name, dest):
    if not dest.exists():
        fetch(hf_url(repo, revision, name), dest, hf_files(repo, revision)[name])


def run(step, command, **kwargs):
    print(f'{step}: {" ".join(map(str, command))}', flush=True)
    if subprocess.run(command, **kwargs).returncode != 0:
        fail(f'{step} failed (see the output above)')


def make_venv(venv):
    """venv's python, the venv made of this Python; one whose setup was cut off is made again."""
    python = venv / ('Scripts/python.exe' if sys.platform == 'win32' else 'bin/python3')
    if not python.exists() or subprocess.run([str(python), '-m', 'pip', '--version'], capture_output=True).returncode != 0:
        run('venv', [sys.executable, '-m', 'venv', str(venv)])
    return python


def check_driver():
    try:
        out = subprocess.run(['nvidia-smi', '--query-gpu=name,driver_version', '--format=csv,noheader'],
                             capture_output=True, text=True, timeout=30).stdout.strip()
    except OSError:
        fail('nvidia-smi not found: the service needs an NVIDIA GPU and its driver')
    if not out:
        fail('nvidia-smi lists no GPU: the service needs an NVIDIA GPU and its driver')
    name, driver = [s.strip() for s in out.splitlines()[0].split(',')]
    if int(driver.split('.')[0]) < MIN_DRIVER:
        fail(f'{name} has driver {driver}; update the NVIDIA driver to {MIN_DRIVER} or newer')
    print(f'GPU {name}, driver {driver}', flush=True)
