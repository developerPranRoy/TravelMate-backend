#!/usr/bin/env node
/**
 * Dumps every OpenStreetMap place in the local database to a JSON file that
 * `POST /api/places/import` accepts. Useful when the production host cannot
 * reach Overpass itself:
 *
 *   npm run places:export -- places.json
 *
 * then, per destination in the file, POST { destinationId, places, replace: true }.
 */
const fs = require('node:fs');
const path = require('node:path');
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

(async () => {
  const output = process.argv[2];

  if (!output) {
    console.error('usage: node scripts/export-places.js <output.json>');
    process.exit(1);
  }

  const destinations = await prisma.destination.findMany({
    include: { places: { where: { source: 'osm' } } },
    orderBy: { name: 'asc' },
  });

  const snapshot = {};

  for (const destination of destinations) {
    snapshot[destination.slug] = {
      name: destination.name,
      latitude: destination.latitude,
      longitude: destination.longitude,
      places: destination.places.map((place) => ({
        externalId: place.externalId,
        name: place.name,
        type: place.type,
        address: place.address,
        latitude: place.latitude,
        longitude: place.longitude,
        phone: place.phone,
        website: place.website,
        stars: place.stars,
      })),
    };

    console.log(`${destination.name.padEnd(16)} ${destination.places.length} places`);
  }

  fs.mkdirSync(path.dirname(path.resolve(output)), { recursive: true });
  fs.writeFileSync(output, JSON.stringify(snapshot, null, 2));
  console.log(`\nWrote ${output}`);

  await prisma.$disconnect();
})().catch(async (err) => {
  console.error(err);
  await prisma.$disconnect();
  process.exit(1);
});
