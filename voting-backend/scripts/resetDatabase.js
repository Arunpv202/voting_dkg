const db = require('../models');

async function resetDatabase() {
    try {
        console.log('🔄 Disabling Foreign Key Checks...');
        await db.sequelize.query('SET FOREIGN_KEY_CHECKS = 0');

        console.log('🔄 Dropping and Recreating tables (force: true)...');
        // force: true drops tables if they exist and creates new ones
        await db.sequelize.query('DROP TABLE IF EXISTS `authorities`'); // Manually drop the outlier table if needed, or just let force:true handle the known ones.
        // Actually, just disabling FK checks is enough for drop to work?
        // No, DROP TABLE checks FKs unless checks are off.

        await db.sequelize.sync({ force: true });

        console.log('🔄 Enabling Foreign Key Checks...');
        await db.sequelize.query('SET FOREIGN_KEY_CHECKS = 1');

        console.log('✅ Database reset successfully. All tables dropped and recreated.');
        process.exit(0);
    } catch (error) {
        console.error('❌ Error resetting database:', error);
        process.exit(1);
    }
}

resetDatabase();
