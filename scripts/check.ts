/** Headless deterministic checks for the arcade racing simulation. Run with npm run check. */
import { TRACKS, CRAFT, makeRace, updateRace, formatTime, type WeaponType } from "../src/core/race.ts";
import { trackProfile, buildTrackBlueprint } from "../src/core/track-engineering.ts";
import { controlledDriftCharge } from "../src/core/physics.ts";
import { rivalPace } from "../src/core/ai/difficulty.ts";
import { ChunkWorld } from "../src/world/chunk-world.ts";
import { recordRound, type ChampionshipSave } from "../src/core/championship.ts";
import { fbm, noise2, noise3 } from "../src/lib/noise.ts";
import { calculateRaceScore, cleanPilotName, getHighScores, recordHighScore } from "../src/store/high-scores.ts";

let failed=0;
function ok(condition:unknown,message:string){if(!condition){failed++;console.error("FAIL",message);}}
ok(TRACKS.length===3,"three original circuits are available");
for(const track of TRACKS){
    const a=makeRace(track,42), b=makeRace(track,42);
    ok(a.rivals.map(r=>r.lateral).join()===b.rivals.map(r=>r.lateral).join(),`${track.name}: deterministic grid`);
    a.countdown=0; a.throttle=1;
    for(let i=0;i<2400;i++)updateRace(a,1/60);
    ok(a.player.progress>0,`${track.name}: player advances`);
    ok(a.player.speed>0,`${track.name}: thrust accelerates`);
    ok(a.player.lap>=1,`${track.name}: lap progression`);
    ok(a.rivals.every(r=>r.progress>0),`${track.name}: rivals advance`);
}
ok(controlledDriftCharge(1,80,.8,.6,1)>0,"boost charge requires actual controlled lateral slip");
ok(controlledDriftCharge(1,80,0,0,1)===0,"holding airbrake in a straight line does not charge boost");
ok(rivalPace(1.02,20)>rivalPace(1.02,-20),"AI pace adapts to race position without excessive catch-up spikes");
const n2=noise2(17),n3=noise3(17);
ok(n2(1.25,2.5)===noise2(17)(1.25,2.5),"seeded 2D noise is repeatable");
ok(n3(1.25,2.5,3.75)===noise3(17)(1.25,2.5,3.75),"seeded 3D noise is repeatable");
ok(Math.abs(fbm(n2,[1.2,3.4]))<=1,"fractal terrain noise stays bounded");
ok(formatTime(65.123)==="01:05.123","race timer formatting");
// Race clock starts on green; completed first laps are included in best-lap history.
const clockRace=makeRace(TRACKS[0],5);clockRace.countdown=.5;updateRace(clockRace,.25);updateRace(clockRace,.25);
ok(clockRace.time===0,"countdown is excluded from recorded race time");clockRace.countdown=0;clockRace.throttle=1;clockRace.player.speed=100;clockRace.player.progress=99.95;updateRace(clockRace,1/60);
ok(clockRace.lapTimes.length===1&&clockRace.bestLap>0,"first completed lap is recorded as a valid lap time");
// Local High Scores are independent of network services and retain a bounded, ranked history.
const localValues=new Map<string,string>();
Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{getItem:(key:string)=>localValues.get(key)??null,setItem:(key:string,value:string)=>localValues.set(key,value)}});
const localScoreA=recordHighScore({username:"  ACE  PILOT ",score:12000,track:TRACKS[0].name,gameMode:"race",craft:CRAFT[0].id,finishPosition:1,raceTimeMs:60000,bestLapMs:19000});
recordHighScore({username:"RIVAL",score:9000,track:TRACKS[0].name,gameMode:"race",craft:CRAFT[1].id,finishPosition:2,raceTimeMs:65000,bestLapMs:21000});
recordHighScore({username:"TIME TRIAL",score:18000,track:TRACKS[1].name,gameMode:"time-trial",craft:CRAFT[2].id,finishPosition:1,raceTimeMs:50000,bestLapMs:16000});
ok(localScoreA.username==="ACE PILOT","local High Scores normalise pilot callsigns");
ok(getHighScores(TRACKS[0].name,"race").length===2&&getHighScores(TRACKS[0].name,"race")[0].score===12000,"local High Scores filter and rank by circuit and format");
ok(!/[<>]/.test(cleanPilotName("<script>ACE</script>")),"pilot callsigns strip markup characters");
ok(calculateRaceScore("time-trial",1,50,16)>calculateRaceScore("time-trial",1,60,20),"time-trial scoring rewards faster runs");
// Advanced physics, weapon pickup / discharge, vehicle tuning and track profiles.
const tuned=makeRace(TRACKS[0],7,CRAFT[2]);
ok(tuned.craft.id==="ion"&&tuned.player.colour===CRAFT[2].colour,"selected craft is carried into the race state");
ok(tuned.player.shield>100,"craft shield tuning changes starting shield capacity");
tuned.countdown=0;tuned.throttle=1;tuned.steer=.2;tuned.airbrake=1;
for(let i=0;i<600;i++)updateRace(tuned,1/60);
ok(tuned.player.speed>0,"advanced physics accelerates under throttle");
ok(Math.abs(tuned.player.lateral)>0,"steering produces lateral movement");
ok(tuned.player.boost>0,"drifting under throttle charges boost");
ok(tuned.player.weapon!==null,"race-line pickup grants a weapon");
const loaded=tuned.player.weapon as WeaponType;tuned.fireInput=true;updateRace(tuned,1/60);
ok(tuned.player.weapon===null||loaded==="shield","firing consumes a projectile weapon");
if(loaded==="shield")ok(tuned.player.shield>0,"shield pickup can be activated");
const profile=trackProfile(TRACKS[0],.25),blueprint=buildTrackBlueprint(TRACKS[1]);
ok(Number.isFinite(profile.bank)&&Number.isFinite(profile.grade),"track profile produces finite bank and grade");
ok(blueprint.length===240,"track engineering blueprint has deterministic sampled sections");
ok(trackProfile(TRACKS[0],.33).loopAngle>0,"Neon Causeway contains a vertical loop section");
ok(trackProfile(TRACKS[1],.24).corkscrewAngle>0,"Frost Circuit contains a corkscrew section");
for(const track of TRACKS){
 const start=trackProfile(track,0),end=trackProfile(track,1);
 ok(Number.isFinite(start.bank)&&Number.isFinite(end.bank),`${track.name}: track frame remains finite at the lap seam`);
 const edgeRace=makeRace(track,11);edgeRace.countdown=0;edgeRace.throttle=1;edgeRace.player.lateral=track.width*.6;const hull=edgeRace.player.hull;updateRace(edgeRace,1/60);
 ok(edgeRace.player.hull<hull,`${track.name}: wall contact damages the hull`);
 ok(Number.isFinite(edgeRace.player.lateralVelocity),`${track.name}: lateral physics remains finite`);
}
const lowGrip=makeRace(TRACKS[0],3,CRAFT[1]),highGrip=makeRace(TRACKS[0],3,CRAFT[3]);
for(const race of [lowGrip,highGrip]){race.countdown=0;race.throttle=1;race.steer=1;race.airbrake=1;for(let i=0;i<120;i++)updateRace(race,1/60);}
ok(Math.abs(lowGrip.player.lateral)>0&&Math.abs(highGrip.player.lateral)>0,"different craft can sustain a controlled drift");
const braking=makeRace(TRACKS[0],9);braking.countdown=0;braking.throttle=1;for(let i=0;i<180;i++)updateRace(braking,1/60);const cruise=braking.player.speed;braking.throttle=0;braking.brake=1;for(let i=0;i<90;i++)updateRace(braking,1/60);ok(braking.player.speed<cruise,"braking reduces forward speed");
const boostRace=makeRace(TRACKS[0],9);boostRace.countdown=0;boostRace.player.boost=.8;boostRace.throttle=1;const beforeBoost=boostRace.player.speed;boostRace.boostInput=true;updateRace(boostRace,1/60);ok(boostRace.player.speed>beforeBoost,"charged boost adds forward acceleration");
const chunks=new ChunkWorld(32,2,40);const visible=chunks.update(0,0,1);ok(visible.length>0&&visible.every(c=>c.lod>=0),"voxel chunk scheduler creates visible distance LOD records");chunks.update(96,0,2);ok(chunks.stats().resident<=40,"voxel chunk residency remains bounded while streaming");
let championship:ChampionshipSave={version:1,points:0,credits:1200,unlockedTracks:[TRACKS[0].name],unlockedCraft:[CRAFT[0].id],results:[],round:0};for(let i=0;i<6;i++)championship=recordRound(championship,TRACKS[i%TRACKS.length],1,60,20);ok(championship.points===600&&championship.unlockedCraft.includes(CRAFT[3].id),"championship rewards unlock later hovercraft");ok(championship.unlockedTracks.length===TRACKS.length,"championship rounds unlock all circuits");
const solo=makeRace(TRACKS[0],42);solo.rivals=[];solo.countdown=0;solo.throttle=1;for(let i=0;i<120;i++)updateRace(solo,1/60);ok(solo.rivals.length===0&&solo.position===1&&solo.player.progress>0,"solo time-trial simulation runs without AI opponents");
const aiCombat=makeRace(TRACKS[0],42);aiCombat.countdown=0;aiCombat.throttle=1;let sawAiFire=false;for(let i=0;i<600;i++){updateRace(aiCombat,1/60);if(aiCombat.projectiles.some(shot=>shot.owner>0))sawAiFire=true;}ok(sawAiFire,"rival pilots can launch combat weapons");

if(failed)throw new Error(`${failed} racing checks failed`);
console.log("Drift Racer checks passed.");
