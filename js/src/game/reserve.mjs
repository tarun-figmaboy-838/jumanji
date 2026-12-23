// Engine-independent rules for the seven action runs. Call only during live play.
// The caller controls collision detection, clocks, distinct impact order and gate state.
export function fresh(e) {
  return {balls:e.startBalls, streak:0, bank:null, active:null, remaining:0}
}
export function startRun(e, entry=fresh(e), retry=false) {
  const reserve={...entry}
  // every run starts with at least this many balls: a top-up at each gate, so a long run is never lost before it starts
  reserve.balls=Math.max(e.runStartFloor ?? 0, reserve.balls)
  if (retry) {
    reserve.balls=Math.max(e.checkpointRetryFloor, reserve.balls)
    reserve.streak=0
  }
  let nextShot=-Infinity, immuneUntil=-Infinity
  const seen=new Set()
  function volleySize(){return Math.min(e.maxVolley, 1+Math.floor(reserve.streak/e.comboStep))}
  function unique(id) {
    if(!id || seen.has(id)) return false
    seen.add(id)
    return true
  }
  function readReserve(){return {...reserve}}
  return {
    snapshot:readReserve,
    volleySize,
    // now = elapsed unpaused seconds in this run, before any focus slowdown.
    fire(now){
      const free=reserve.active==='flow'
      if(now+1e-8<nextShot || (!free && reserve.balls<e.costPerVolley)) return null
      nextShot=now+e.shotCooldownSec
      if(!free) reserve.balls-=e.costPerVolley
      return {count:reserve.active==='burst'?1:volleySize(), mode:reserve.active, spent:free?0:e.costPerVolley}
    },
    crystal(pickup, hit=true){
      const reward=e.crystalRewards[pickup.kind]
      if(!Number.isFinite(reward)||!unique(pickup.id)) return 0
      if(!hit){reserve.streak=0;return 0}
      reserve.balls+=reward
      reserve.streak++
      return reward
    },
    crash(id, now){
      if(!unique(id)) return 0
      reserve.streak=0
      if(now<immuneUntil) return 0
      immuneUntil=now+e.collisionCooldownSec
      const loss=Math.min(reserve.balls,e.collisionCost)
      reserve.balls-=loss
      return loss
    },
    collect(id,kind){
      if(!['flow','focus','burst'].includes(kind)||reserve.bank||!unique(id))return false
      reserve.bank=kind
      return true
    },
    activate(){
      if(!reserve.bank || reserve.active || reserve.balls<=0)return false
      reserve.active=reserve.bank
      reserve.bank=null
      reserve.remaining=e.boostDurationSec
      return true
    },
    tick(unpausedDelta){
      if(!Number.isFinite(unpausedDelta)||unpausedDelta<0)throw Error('Bad time step')
      reserve.remaining=Math.max(0,reserve.remaining-unpausedDelta)
      if(reserve.remaining<=1e-8){reserve.remaining=0;reserve.active=null}
    },
    // A bonus wall answered: exactly n balls (a refill or a rescue), once per answer; nothing else changes.
    grant(n){
      if(!Number.isFinite(n)||n<=0)return 0
      reserve.balls+=n
      return n
    },
    // End the run only after resolving this tick's hits and every in-flight rescue opportunity.
    exhausted(inFlight){
      return reserve.balls===0 && inFlight===0 && reserve.active!=='flow'
    }
  }
}
