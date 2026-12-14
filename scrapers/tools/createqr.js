const QRCode = require('qrcode');

async function createQR(text) {
    try {
        if (!text) throw new Error("Text/URL is required");

        // Generate QR code as a Base64 Data URL (Kish Green Theme)
        const qrDataUrl = await QRCode.toDataURL(text, {
            width: 600,
            margin: 2,
            color: {
                dark: '#00ff88', // Kish Green
                light: '#0a0a1a' // Dark Background
            }
        });

        return { image_url: qrDataUrl };
    } catch (error) {
        throw new Error(`QR Error: ${error.message}`);
    }
}

module.exports = { createQR };
