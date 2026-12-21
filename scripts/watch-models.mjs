// The spinning pixel models the Skywatch Radar watch app shows on a plane's info page.
// Each model is a sprite sheet in watch/sprites/<name>.png (12 frames, 3 x 4, 120 x 60 each), drawn by
// watch/sprite-maker (three.js, run with Playwright). The watch app bundles a copy of the sheets.
// A plane's model index goes into its watch tile so the watch knows which sheet to fetch.
export const MODELS = ['jet2', 'heavy2', 'heavy4', 'rjet', 'bizjet', 'tri', 'cargo4', 'tprop2_high', 'tprop2_low',
  'tprop4', 'single_high', 'single_low', 'twin_piston', 'fighter', 'heli', 'glider',
  'iss', 'starlink', 'hubble', 'sat', 'cubesat'];
const I = Object.fromEntries(MODELS.map((m, i) => [m, i]));

const FIGHTER = /\bF-\d|F\/A-18|EUROFIGHTER|TYPHOON|RAFALE|MIRAGE|GRIPEN|TORNADO|\bMIG-|SUKHOI|\bSU-\d|HORNET|HARRIER|THUNDERBOLT|TALON|\bT-38|\bT-45|\bT-7\b|HAWK\b|ALPHA JET|\bL-39|\bL-159|AERMACCHI|\bM-346|\bA-4\b|SKYHAWK II|\bJ-\d|\bJF-17|TEJAS|\bKFIR|\bJAGUAR|\bAMX\b|STARFIGHTER|PHANTOM|TIGER II|FREEDOM FIGHTER|\bA-10\b|\bS-3\b|PROWLER|GROWLER|\bB-1\b|\bB-2\b|\bSR-71|\bU-2\b/;
const BIZJET = /GULFSTREAM|GLOBAL|CHALLENGER|FALCON|CITATION|LEARJET|\bLEAR\b|HAWKER|PHENOM|PRAETOR|LEGACY|LINEAGE|HONDA|PREMIER|BEECHJET|SABRELINER|WESTWIND|ASTRA|ASTRA|PC-24|NEXTANT|JETSTAR|HS-?125|CORVETTE|DIAMOND|MU-300|VISION|ECLIPSE|STRATOS|EPIC|SYBERJET|SPECTRUM/;
const REAR = /CRJ|REGIONAL ?JET|CL-600-2|ERJ-1[34]|EMB-135|EMB-145|EMB-140|\bDC-9|\bMD-8|\bMD-9|\b717\b|\bF-?28|FELLOWSHIP|FOKKER 70|FOKKER 100|\bF-?70\b|\bF-?100\b|1-11|ONE-ELEVEN|\bTU-134|\bYAK-40|\bYAK-42|CARAVELLE|VFW-614/;
const CARGO4 = /GLOBEMASTER|GALAXY|STARLIFTER|\bC-17\b|\bC-5\b|\bC-141|\bIL-76|\bAN-124|\bAN-225|\bA400|ATLAS|\bKC-390|\bC-2\b|\bY-20\b|\bBAE 146|\bAVRO RJ|\b146\b/;
const HIGH1 = /CESSNA (1[2-9]\d|20[5-7])|\bCESSNA 1|SKYHAWK|SKYLANE|SKYWAGON|CARDINAL|\bCUB\b|SUPER CUB|HUSKY|MAULE|STINSON|AERONCA|CHAMPION|DECATHLON|CITABRIA|SCOUT|BEAVER|OTTER|KITFOX|ZENITH|RANS|SAVAGE|CARAVAN|\b208\b|KODIAK|PORTER|HELIO|GIPPSLAND|\bAN-2\b|DROMADER|THRUSH|AIR TRACTOR|AT-[45]\d\d|PAWNEE|ULTRALIGHT|COURIER/;
const HIGH2 = /\bATR\b|ATR-|DASH ?8|DHC-8|DHC-7|DHC-6|DHC-5|TWIN OTTER|BUFFALO|\bQ400|SKYVAN|\bSHORTS?\b|SHERPA|DORNIER 228|DO-?228|\bDO-?328|\bCASA\b|C-?295|CN-?235|C-?212|AVIOCAR|\bAN-2[4-8]|\bAN-3[0-2]|\bAN-38|\bAN-72|FOKKER 50|\bF-?27\b|FRIENDSHIP|ISLANDER|\bBN-2|TRISLANDER|NOMAD|\bL-410|TURBOLET|\bMA60|\bXIAN Y|PARTENAVIA|\bP\.?68|COMMANDER 680|AERO COMMANDER|TWIN COMMANDER|\bC-27|SPARTAN|\bG\.222|SKYTRUCK|\bM28\b/;

// name, desc (e.g. L2J), wtc (L/M/H/J) -> model index, or -1 for none (balloons, airships)
export function modelForType(name = '', desc = '', wtc = '') {
  const n = String(name).toUpperCase();
  const kind = desc[0], eng = Number(desc[1]) || 1, fuel = desc[2];
  if (kind === 'H') return I.heli;
  if (kind === 'G') return I.glider;
  if (kind === 'B' || kind === 'D' || kind === 'V') return -1;
  if (kind === 'R') return I.tprop2_high;            // tiltrotor
  if (fuel === 'J') {
    if (FIGHTER.test(n)) return I.fighter;
    if (BIZJET.test(n)) return I.bizjet;
    if (eng >= 5) return I.heavy4;
    if (eng === 4) return CARGO4.test(n) || wtc !== 'H' ? I.cargo4 : I.heavy4;
    if (eng === 3) return I.tri;
    if (eng === 1) return I.fighter;
    if (wtc === 'H' || wtc === 'J') return I.heavy2;
    if (REAR.test(n)) return I.rjet;
    if (wtc === 'L') return I.bizjet;
    return I.jet2;
  }
  if (fuel === 'T' || fuel === 'P') {
    if (eng >= 3) return I.tprop4;
    if (eng === 2) {
      if (kind === 'A' || HIGH2.test(n)) return I.tprop2_high;
      return fuel === 'T' ? I.tprop2_low : I.twin_piston;
    }
    if (kind === 'A' || kind === 'S' || HIGH1.test(n)) return I.single_high;
    return I.single_low;
  }
  if (fuel === 'E') return eng >= 2 ? I.twin_piston : I.single_low;
  return -1;
}
