// Every prisma command (migrate, generate, studio) reads the database from the same place as the API.
require('./scripts/load-env.js');

module.exports = { schema: 'prisma/schema.prisma' };
