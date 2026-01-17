const db = require('./models');

async function verifyToken() {
    try {
        const tokens = await db.RegistrationToken.findAll({
            where: { election_id: 'smith' }
        });

        console.log("Checking vs User Value: 13170439070498017522938178271649858929221602058672885897990191246396290987132");

        tokens.forEach(t => {
            const match = t.commitment === "13170439070498017522938178271649858929221602058672885897990191246396290987132";
            console.log(`ID: ${t.id}`);
            console.log(`Val: ${t.commitment}`);
            console.log(`Match? ${match}`);
        });
    } catch (e) {
        console.error(e);
    }
}

verifyToken();
