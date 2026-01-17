const db = require('./models');

async function dumpTokens() {
    try {
        const tokens = await db.RegistrationToken.findAll({
            where: { election_id: 'smith' }
        });

        console.log("--- START DUMP ---");
        tokens.forEach(t => {
            console.log(`ID:${t.id}|VAL:${t.commitment}`);
        });
        console.log("--- END DUMP ---");
    } catch (e) {
        console.error(e);
    }
}

dumpTokens();
