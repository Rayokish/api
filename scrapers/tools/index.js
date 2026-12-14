const { createQR } = require('./createqr');
const { removeBg } = require('./removebg');
const { upscaleImage } = require('./upscaler');
const { photoEditor } = require('./photoeditor');
const { ocr } = require('./ocr');
const { toPdf } = require('./topdf');
const { uploadFile } = require('./upload');
const { dnsCheck } = require('./dnscheck');
const { httpHeaders } = require('./httpheaders');
const { serverCheck } = require('./servercheck');
const { carbon } = require('./carbon');
const { fancy } = require('./fancy');

module.exports = {
    createQR,
    removeBg,
    upscaleImage,
    photoEditor,
    ocr,
    toPdf,
    uploadFile,
    dnsCheck,
    httpHeaders,
    serverCheck,
    carbon,
    fancy
};
