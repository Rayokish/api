
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const UPLOAD_DIR = path.resolve(__dirname, '../../public/uploads');

async function uploadFile(tempPath, filename, mimetype) {
    let filePath = null;

    try {
        if (!tempPath) {
            throw new Error('Temporary file path is required');
        }

        // Ensure temporary file exists.
        const info = await fs.promises.stat(tempPath);

        if (!info.isFile()) {
            throw new Error('Uploaded file is invalid');
        }

        // Ensure upload directory exists.
        await fs.promises.mkdir(UPLOAD_DIR, {
            recursive: true
        });

        // Sanitize original filename.
        const originalName = path
            .basename(String(filename || 'upload'))
            .replace(/[^a-zA-Z0-9.-]/g, '_')
            .slice(0, 120) || 'upload';

        // Generate unique filename.
        const safeName =
            `${Date.now()}-${crypto.randomBytes(6).toString('hex')}-${originalName}`;

        filePath = path.join(UPLOAD_DIR, safeName);

        // Move file into public uploads directory.
        await fs.promises.copyFile(
            tempPath,
            filePath,
            fs.constants.COPYFILE_EXCL
        );

        // Remove temporary file after successful copy.
        await fs.promises.rm(tempPath, {
            force: true
        });

        const baseUrl = (
            process.env.BASE_URL || 'https://api.kishtech.co.ke'
        ).replace(/\/+$/, '');

        return {
            url: `${baseUrl}/uploads/${encodeURIComponent(safeName)}`,
            filename: safeName,
            size: info.size,
            mimetype: mimetype || 'application/octet-stream'
        };

    } catch (error) {
        // Remove incomplete destination file.
        if (filePath) {
            await fs.promises.rm(filePath, {
                force: true
            }).catch(() => {});
        }

        // Clean temporary file after failure.
        if (tempPath) {
            await fs.promises.rm(tempPath, {
                force: true
            }).catch(() => {});
        }

        throw new Error(`Upload Error: ${error.message}`);
    }
}

// ============================================================
// UPLOAD STORAGE HEALTH CHECK
// ============================================================

async function checkUploadStorage() {
    const startedAt = Date.now();
    let testFile = null;

    try {
        await fs.promises.mkdir(UPLOAD_DIR, {
            recursive: true
        });

        await fs.promises.access(
            UPLOAD_DIR,
            fs.constants.R_OK | fs.constants.W_OK
        );

        const stats = await fs.promises.stat(UPLOAD_DIR);

        if (!stats.isDirectory()) {
            throw new Error('Upload storage path is not a directory');
        }

        // Verify actual write permission.
        testFile = path.join(
            UPLOAD_DIR,
            `.health-${process.pid}-${crypto.randomBytes(8).toString('hex')}.tmp`
        );

        await fs.promises.writeFile(testFile, 'health-check', {
            flag: 'wx'
        });

        await fs.promises.rm(testFile, {
            force: true
        });

        testFile = null;

        return {
            ready: true,
            storage: 'local',
            writable: true,
            responseTime: Date.now() - startedAt
        };

    } catch (error) {
        return {
            ready: false,
            storage: 'local',
            writable: false,
            error: error.message,
            responseTime: Date.now() - startedAt
        };

    } finally {
        if (testFile) {
            await fs.promises.rm(testFile, {
                force: true
            }).catch(() => {});
        }
    }
}

module.exports = {
    uploadFile,
    checkUploadStorage,
    UPLOAD_DIR
};
