const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

async function uploadFile(tempPath, filename, mimetype) {
    let filePath;
    try {
        const uploadDir = path.join(__dirname, '../../public/uploads');
        await fs.promises.mkdir(uploadDir, { recursive: true });

        const originalName = path.basename(String(filename || 'upload')).replace(/[^a-zA-Z0-9.-]/g, '_').slice(0, 120) || 'upload';
        const safeName = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}-${originalName}`;
        filePath = path.join(uploadDir, safeName);
        const info = await fs.promises.stat(tempPath);
        await fs.promises.copyFile(tempPath, filePath, fs.constants.COPYFILE_EXCL);
        await fs.promises.rm(tempPath, { force: true });

        const baseUrl = process.env.BASE_URL || 'https://api.kishtech.co.ke';
        return {
            url: `${baseUrl}/uploads/${safeName}`,
            filename: safeName,
            size: info.size,
            mimetype
        };
    } catch (error) {
        if (filePath) await fs.promises.rm(filePath, { force: true }).catch(() => {});
        if (tempPath) await fs.promises.rm(tempPath, { force: true }).catch(() => {});
        throw new Error(`Upload Error: ${error.message}`);
    }
}

module.exports = { uploadFile };
