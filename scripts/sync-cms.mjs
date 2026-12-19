// Synchronise le CMS Goood Studio (Payload, cms.gooodstudio.com) vers cms/*.csv.
// Remplace la synchro Google Sheet : mêmes fichiers, mêmes colonnes, donc le site ne change pas.
// Les visuels choisis dans le CMS (formations, livres) sont copiés dans public/img/.
//
// Variables :
//   CMS_URL     adresse du CMS (sans elle, rien ne change : les CSV commités font foi)
//   CMS_CLIENT  identifiant du client dans le CMS (défaut : veronique-liesse)
//   CMS_CLE     clé du robot (facultative) : sans elle, seuls les contenus publiés sont lus,
//               ce qui suffit pour construire le site.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const BASE = (process.env.CMS_URL || '').replace(/\/$/, '');
const CLIENT = process.env.CMS_CLIENT || 'veronique-liesse';
if (!BASE) {
  console.log('CMS_URL absent : on garde les CSV du dépôt.');
  process.exit(0);
}
const entetes = process.env.CMS_CLE ? { Authorization: `utilisateurs API-Key ${process.env.CMS_CLE}` } : {};

async function lire(chemin) {
  const rep = await fetch(BASE + chemin, { headers: entetes });
  if (!rep.ok) throw new Error(`${chemin} → ${rep.status}`);
  return rep.json();
}

const { docs: clients } = await lire(`/api/clients?where[slug][equals]=${encodeURIComponent(CLIENT)}&depth=0&limit=1`);
if (!clients[0]) throw new Error(`Client « ${CLIENT} » introuvable dans le CMS.`);
const idClient = clients[0].id;

const tout = async (collection, tri = 'ordre') =>
  (await lire(`/api/${collection}?where[client][equals]=${idClient}&limit=0&depth=1&sort=${tri}`)).docs;

// CSV au format des fichiers existants : guillemets seulement si nécessaire, fin de ligne LF.
const cellule = (v) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const ecrireCsv = (nom, colonnes, lignes) => {
  const texte = [colonnes, ...lignes.map((l) => colonnes.map((c) => l[c]))].map((l) => l.map(cellule).join(',')).join('\n') + '\n';
  writeFileSync(`cms/${nom}.csv`, texte);
  console.log(`cms/${nom}.csv : ${lignes.length} ligne(s)`);
};
const ouiNon = (b) => (b ? 'oui' : 'non');
const nombre = (n) => (n === null || n === undefined ? '' : Number.isInteger(n) ? String(n) : String(n));

// Copie le visuel choisi dans le CMS sous le nom attendu par le site, seulement s'il a changé.
// Le CMS garde l'empreinte du fichier tel qu'envoyé : si le fichier du dépôt a la même,
// on ne touche à rien (le CMS réencode les WebP, on garde donc l'original du dépôt).
const empreinte = (b) => createHash('sha256').update(b).digest('hex');
let images = 0;
async function copierVisuel(visuel, dossier, nom) {
  if (!visuel || typeof visuel !== 'object' || !visuel.url || !nom) return;
  const cible = `public/img/${dossier}/${nom}`;
  if (existsSync(cible) && visuel.empreinte && empreinte(readFileSync(cible)) === visuel.empreinte) return;
  const url = visuel.url.startsWith('http') ? visuel.url : BASE + visuel.url;
  const rep = await fetch(url);
  if (!rep.ok) return console.error(`Visuel ${nom} illisible (${rep.status}).`);
  const octets = Buffer.from(await rep.arrayBuffer());
  if (existsSync(cible) && empreinte(readFileSync(cible)) === empreinte(octets)) return;
  writeFileSync(cible, octets);
  images++;
}

const formations = await tout('formations');
for (const f of formations) await copierVisuel(f.visuel, 'formations', f.image);
ecrireCsv(
  'formations',
  ['slug', 'publie', 'ordre', 'titre', 'categorie', 'resume', 'prix_eur', 'eleves', 'lecons', 'duree', 'image', 'lien_achat', 'texte', 'chapitres'],
  formations.map((f) => ({
    ...f,
    publie: ouiNon(f.publie),
    ordre: nombre(f.ordre),
    prix_eur: nombre(f.prix_eur),
    eleves: nombre(f.eleves),
    lecons: nombre(f.lecons),
    chapitres: (f.chapitres || []).map((c) => c.titre).join(' | '),
  })),
);

const temoignages = await tout('temoignages');
ecrireCsv(
  'temoignages',
  ['publie', 'ordre', 'prenom', 'metier', 'texte', 'formation', 'pages', 'accord', 'source'],
  temoignages.map((t) => ({ ...t, publie: ouiNon(t.publie), ordre: nombre(t.ordre), pages: (t.pages || []).join(',') })),
);

ecrireCsv('faq', ['page', 'question', 'reponse'], await tout('faq'));

const livres = await tout('livres');
for (const l of livres) await copierVisuel(l.visuel, 'livres', l.image);
ecrireCsv('livres', ['ordre', 'titre', 'editeur', 'image', 'resume'], livres.map((l) => ({ ...l, ordre: nombre(l.ordre) })));

ecrireCsv('presse', ['ordre', 'media', 'type'], (await tout('presse')).map((p) => ({ ...p, ordre: nombre(p.ordre) })));

const [reglages] = await tout('reglages-site', 'createdAt');
if (!reglages) throw new Error('Aucun réglage du site dans le CMS.');
ecrireCsv('reglages', ['cle', 'valeur', 'note'], reglages.reglages || []);

console.log(`Synchro CMS terminée (${images} image(s) mise(s) à jour).`);
