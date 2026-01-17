const db = require('./models');

async function fixTokens() {
    try {
        const tokens = await db.RegistrationToken.findAll({
            where: { election_id: 'smith' }
        });

        console.log("Fixing", tokens.length, "tokens.");
        for (const t of tokens) {
            if (t.commitment.startsWith('0x')) {
                const fixed = t.commitment.substring(2); // Remove '0x'
                t.commitment = fixed;
                await t.save();
                console.log(`Fixed ID: ${t.id} -> ${fixed}`);
            }
        }
        console.log("Done.");
    } catch (e) {
        console.error(e);
    }
}

fixTokens();
