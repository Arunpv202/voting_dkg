const db = require('./models');

async function checkTokens() {
    try {
        const tokens = await db.RegistrationToken.findAll({
            where: { election_id: 'smith' }
        });

        console.log("Found", tokens.length, "tokens.");
        tokens.forEach(t => {
            console.log(`ID: ${t.id}, Commitment: ${t.commitment}`);
        });
    } catch (e) {
        console.error(e);
    }
}

checkTokens();
