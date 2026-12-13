const Photo360 = require('abir-photo360-apis');

// ✅ Verified Ephoto360 effect URLs
const EFFECTS = {
    deadpool: 'https://en.ephoto360.com/create-text-effects-in-the-style-of-the-deadpool-logo-818.html',
    comic3d: 'https://en.ephoto360.com/create-online-3d-comic-style-text-effects-817.html',
    dragonball: 'https://en.ephoto360.com/create-dragon-ball-style-text-effects-online-809.html',
    silver3d: 'https://en.ephoto360.com/glossy-silver-3d-text-effect-3153.html',
    colorfulneon: 'https://en.ephoto360.com/create-colorful-neon-light-text-effects-online-797.html'
};

async function generateEffect(effectKey, text) {
    try {
        const url = EFFECTS[effectKey];
        if (!url) throw new Error(`Unknown effect: ${effectKey}`);

        const generator = new Photo360(url);
        generator.setName(text);

        const result = await generator.execute();

        if (!result || !result.imageUrl) {
            throw new Error('Generated image URL not found in response');
        }

        return result.imageUrl;

    } catch (error) {
        throw new Error(`Ephoto360 Error (${effectKey}): ${error.message}`);
    }
}

async function deadpoolEffect(text) { return generateEffect('deadpool', text); }
async function comic3dEffect(text) { return generateEffect('comic3d', text); }
async function dragonballEffect(text) { return generateEffect('dragonball', text); }
async function silver3dEffect(text) { return generateEffect('silver3d', text); }
async function colorfulNeonEffect(text) { return generateEffect('colorfulneon', text); }

module.exports = {
    deadpoolEffect,
    comic3dEffect,
    dragonballEffect,
    silver3dEffect,
    colorfulNeonEffect
};
