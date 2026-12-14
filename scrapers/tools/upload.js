const fs = require('fs');
const path = require('path');

async function uploadFile(buffer, filename, mimetype) {
    try {
        const uploadDir = path.join(__dirname, '../../public/uploads');
        if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

        const safeName = Date.now() + '-' + filename.replace(/[^a-zA-Z0-9.-]/g, '_');
        const filePath = path.join(uploadDir, safeName);
        fs.writeFileSync(filePath, buffer);

        const baseUrl = process.env.BASE_URL || 'https://api.kishtech.co.ke';
        return {
            url: `${baseUrl}/uploads/${safeName}`,
            filename: safeName,
            size: buffer.length,
            mimetype
        };
    } catch (error) {
        throw new Error(`Upload Error: ${error.message}`);
    }
}

module.exports = { uploadFile };
