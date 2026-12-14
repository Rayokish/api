async function fancy(text) {
    try {
        if (!text) throw new Error("Text is required");

        // Fancy Unicode text styles (pure JS, no external API)
        const styles = {
            bold: [...text].map(c => {
                const code = c.charCodeAt(0);
                if (code >= 65 && code <= 90) return String.fromCodePoint(0x1D400 + (code - 65));
                if (code >= 97 && code <= 122) return String.fromCodePoint(0x1D41A + (code - 97));
                if (code >= 48 && code <= 57) return String.fromCodePoint(0x1D7CE + (code - 48));
                return c;
            }).join(''),
            italic: [...text].map(c => {
                const code = c.charCodeAt(0);
                if (code >= 65 && code <= 90) return String.fromCodePoint(0x1D434 + (code - 65));
                if (code >= 97 && code <= 122) return String.fromCodePoint(0x1D44E + (code - 97));
                return c;
            }).join(''),
            monospace: [...text].map(c => {
                const code = c.charCodeAt(0);
                if (code >= 65 && code <= 90) return String.fromCodePoint(0x1D670 + (code - 65));
                if (code >= 97 && code <= 122) return String.fromCodePoint(0x1D68A + (code - 97));
                if (code >= 48 && code <= 57) return String.fromCodePoint(0x1D7F6 + (code - 48));
                return c;
            }).join(''),
            circled: [...text].map(c => {
                const code = c.charCodeAt(0);
                if (code >= 65 && code <= 90) return String.fromCodePoint(0x24B6 + (code - 65));
                if (code >= 97 && code <= 122) return String.fromCodePoint(0x24D0 + (code - 97));
                return c;
            }).join('')
        };

        return { original: text, styles };
    } catch (error) {
        throw new Error(`Fancy Error: ${error.message}`);
    }
}

module.exports = { fancy };
