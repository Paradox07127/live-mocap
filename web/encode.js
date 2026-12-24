'use strict';
// JPEGs for app.js, in a worker: on the page's own thread the browser waits for an idle moment to make one, up to a second.
onmessage = async ({ data: picture }) => {
  const canvas = new OffscreenCanvas(picture.width, picture.height);
  canvas.getContext('2d').drawImage(picture, 0, 0);
  picture.close();
  postMessage(await canvas.convertToBlob({ type: 'image/jpeg', quality: .85 }));
};
