const axios = require('axios');

async function toPdf(query) {
    try {
        if (!query) throw new Error("Text or Markdown is required");

        // MintPDF — free keyless, 3 renders/day per IP
        const response = await axios.post('https://mintpdf.dev/v1/pdf', {
            markdown: query,
            pageNumbers: true
        }, {
            headers: { 'Content-Type': 'application/json' },
            responseType: 'arraybuffer',
            timeout: 30000
        });

        // Convert PDF buffer to base64 data URL
        const base64 = Buffer.from(response.data).toString('base64');
        const dataUrl = `data:application/pdf;base64,${base64}`;

        return {
            pdf_url: dataUrl,
            note: "Free tier: 3 renders/day per IP"
        };
    } catch (error) {
        if (error.response && error.response.status === 429) {
            throw new Error("PDF daily limit reached (3/day per IP). Try again tomorrow.");
        }
        throw new Error(`PDF Error: ${error.message}`);
    }
}

module.exports = { toPdf };
