// Fighters that share one base (fighter.js, jetpit.js, fgstate.js): what the pages have to know about them before anything is
// loaded. Data only: also read by the tools (node). A fighter is offered in the menu when it stands here and in f22.html.
//   spec: FS.<spec> in flight/<id>.js     mod / cls / credits: its module     navy: catapult, hook and wires
//   minRwy: metres     starts: besides the runway starts     rotate: kt for the message at the runway start
//   info: [role, crew, engines, top speed, take-off mass]     foe: aircraft of the computer-flown opponents (assets/ui/fly)
//   look: first look (pitch, rad)     cam: camera distances (main.js)
//   start: { batt, apu, eng: [left, right], canopy, park, lights }: where the switches are, for the cold start list (startup.js)
const CAM = { chase: 26, chaseUp: 5.5, orbit: 32, orbitMin: 12, lso: 22, flyby: 26, shadow: 4 };
export const FIGHTERS = {
  f15: { name: 'F-15C Eagle', label: 'F-15C', spec: 'F15', mod: './f15aircraft.js', cls: 'F15Aircraft', credits: 'F15CREDITS', navy: false, minRwy: 1500, starts: ['fight', 'air'], start0: 'runway', rotate: 150, foe: 'mig29', look: -0.13,
    info: ['Avcı uçağı', '1 pilot', '2× F100-PW-220', 'Mach 2,5', '31 t'], cam: CAM,
    start: { park: 'V tuşu', batt: 'Sağ konsolun önü, ENGINE paneli: EMERG GEN şalteri', apu: 'Aynı panel: JFS STARTER şalteri (~8 sn)', eng: ['ENGINE paneli, sol kenar: L ENG MASTER şalteri', 'ENGINE paneli, sağ kenar: R ENG MASTER şalteri'], canopy: 'O tuşu', lights: 'L tuşu veya sol konsol LIGHTS paneli: ANTI-COLLISION' } },
  f16: { name: 'F-16C Fighting Falcon', label: 'F-16C', spec: 'F16', mod: './f16aircraft.js', cls: 'F16Aircraft', credits: 'F16CREDITS', navy: false, minRwy: 1200, starts: ['fight', 'air'], start0: 'runway', rotate: 145, foe: 'mig29', look: -0.13,
    info: ['Çok amaçlı avcı', '1 pilot', '1× F110-GE-129', 'Mach 2,05', '19,2 t'], cam: { ...CAM, chase: 23, orbit: 29 },
    start: { park: 'V tuşu veya sol konsol: PARKING BRAKE şalteri', batt: 'Sol konsol, ELEC paneli: MAIN PWR şalteri', apu: 'Sol konsol, ENG & JET START paneli: JFS şalteri (~8 sn)', eng: ['JFS şalterinden sonra: gaz kolu IDLE', ''], canopy: 'O tuşu', lights: 'L tuşu veya sol konsol, EXT LIGHTING paneli: MASTER' } },
  f14: { name: 'F-14B Tomcat', label: 'F-14B', spec: 'F14', mod: './f14aircraft.js', cls: 'F14Aircraft', credits: 'F14CREDITS', navy: true, minRwy: 1500, starts: ['fight', 'cat', 'deck', 'final3', 'final8', 'air'], start0: 'cat', rotate: 135, foe: 'mig29', look: -0.13,
    info: ['Uçak gemisi avcısı', '2 kişi', '2× F110-GE-400', 'Mach 2,3', '33,7 t'], cam: { ...CAM, chase: 28, orbit: 34 },
    start: { park: 'V tuşu veya sol yan panel: sarı-siyah BRAKE kolu', batt: 'Sağ konsol, MASTER GEN paneli: EMERG şalteri (kapağın altında)', apu: 'Sağ konsol, AIR SOURCE düğmeleri: OFF (~8 sn)', eng: ['Sol konsol, ENGINE paneli: ENG CRANK şalteri, sola', 'Sol konsol, ENGINE paneli: ENG CRANK şalteri, sağa'], canopy: 'O tuşu', lights: 'L tuşu veya sağ konsol, MASTER LIGHT paneli: ANTI COLLISION' } },
  f18: { name: 'F/A-18C Hornet', label: 'F/A-18C', spec: 'F18', mod: './f18aircraft.js', cls: 'F18Aircraft', credits: 'F18CREDITS', navy: true, minRwy: 1200, starts: ['fight', 'cat', 'deck', 'final3', 'final8', 'air'], start0: 'runway', rotate: 135, foe: 'mig29', look: -0.13,
    info: ['Gösteri uçağı (Blue Angels)', '1 pilot', '2× F404-GE-400', 'Mach 1,8', '23,5 t'], cam: { ...CAM, chase: 25, orbit: 31 },
    start: { park: 'V tuşu veya ön panelin sol altı: PARK BRK kolu', batt: 'Sağ konsolun önü, ELEC paneli: BATT şalteri', apu: 'Sol konsol, ENG CRANK / APU paneli: APU şalteri (~8 sn)', eng: ['APU şalterinin yanı: ENG CRANK şalteri, sola', 'APU şalterinin yanı: ENG CRANK şalteri, sağa'], canopy: 'O tuşu veya sağ yan duvar: CANOPY şalteri', lights: 'L tuşu veya sol konsol, EXT LT paneli: STROBE' } },
  a10: { name: 'A-10A Warthog', label: 'A-10A', spec: 'A10', mod: './a10aircraft.js', cls: 'A10Aircraft', credits: 'A10CREDITS', navy: false, minRwy: 1200, starts: ['fight', 'air'], start0: 'runway', rotate: 130, foe: 'mig29', look: -0.13,
    info: ['Yer taarruz uçağı', '1 pilot', '2× TF34-GE-100', '380 kt', '22,7 t'], cam: { ...CAM, chase: 25, orbit: 31 },
    start: { park: 'V tuşu', batt: 'Sağ konsol, ELECTRICAL POWER paneli: BATTERY şalteri', apu: 'Sol konsol, gaz kollarının arkası: APU şalteri (~8 sn)', eng: ['Gaz kollarının arkası: ENG OPER şalteri, sol', 'Gaz kollarının arkası: ENG OPER şalteri, sağ'], canopy: 'O tuşu veya sol konsol: CANOPY şalteri', lights: 'L tuşu' } },
  mig29: { name: 'MiG-29', label: 'MiG-29', spec: 'MIG29', mod: './mig29aircraft.js', cls: 'MIG29Aircraft', credits: 'MIG29CREDITS', navy: false, minRwy: 1300, starts: ['fight', 'air'], start0: 'runway', rotate: 120, foe: 'f15', look: -0.13, glow: [[-0.843, -0.255, 5.75], [0.843, -0.255, 5.75]],
    info: ['Cephe avcısı', '1 pilot', '2× RD-33', 'Mach 2,25', '18 t'], cam: { ...CAM, chase: 24, orbit: 30 },
    start: { park: 'V tuşu veya çubuktaki fren kolu', batt: 'Sağ yan duvarın arkası: АККУМ БОРТ–АЭРОДРОМ şalteri', apu: 'Sağ konsol: ЗАПУСК НА ЗЕМЛЕ düğmesi (~8 sn, sonra motorlar sırayla)', eng: ['Kendiliğinden, sağ motordan sonra (seçici ДВУХ)', 'Türbin hazır olunca kendiliğinden (seçici ДВУХ)'], canopy: 'O tuşu veya sol önde: ФОНАРЬ kolu', lights: 'L tuşu veya sağ ön duvar: АНО şalteri' } },
  su35: { name: 'Su-35S', label: 'Su-35S', spec: 'SU35', mod: './su35aircraft.js', cls: 'Su35Aircraft', credits: 'SU35CREDITS', navy: false, minRwy: 1500, starts: ['fight', 'air'], start0: 'runway', rotate: 125, foe: 'f22', look: -0.13,
    info: ['Avcı uçağı, itki vektörlü', '1 pilot', '2× AL-41F1S', 'Mach 2,25', '34,5 t'], cam: { ...CAM, chase: 28, orbit: 35 },
    start: { park: 'V tuşu veya diz ekranı: КСС → СТ ТОРМОЗ', batt: 'Sağ konsol, koltuğun yanı: sol veya sağ akü şalteri', apu: 'Akü şalterlerinin solu: VSU şalteri, veya diz ekranı ДВИГ → ВСУ (~8 sn)', eng: ['VSU şalterinin önü: sol motor düğmesi, veya diz ekranı ДВИГ → ЛЕВЫЙ', 'VSU şalterinin önü: sağ motor düğmesi, veya diz ekranı ДВИГ → ПРАВЫЙ'], canopy: 'O tuşu veya diz ekranı: КСС → ФОНАРЬ', lights: 'L tuşu veya ön panelin solu: АНО şalteri' } },
};
