/* Rule #25: cache decoded custom audio elements so consecutive plays do not re-decode files. */
(() => {
    const state={mode:"random",soundId:null,sounds:[],rules:[],ready:null};
    const cache=new Map();
    function getAudio(url){if(!cache.has(url))cache.set(url,new Audio(url));const audio=cache.get(url);audio.currentTime=0;return audio;}
    state.ready=fetch("/api/user/preferences").then(response=>response.ok?response.json():null).then(payload=>{if(payload?.success){state.mode=payload.data.combo_sound_mode||"random";state.soundId=payload.data.combo_sound_id;state.sounds=payload.data.sounds||[];state.rules=payload.data.combo_sound_rules||[]}return state}).catch(()=>state);
    state.play=async(fallback,streak)=>{
        await state.ready;
        let sound=null;const rule=state.rules.find(item=>Number(item.combo_count)===Number(streak));
        if(rule)sound=state.sounds.find(item=>Number(item.id)===Number(rule.sound_id))||null;
        if(!sound&&state.mode==="selected")sound=state.sounds.find(item=>Number(item.id)===Number(state.soundId))||null;
        else if(!sound&&state.mode==="random"&&state.sounds.length)sound=state.sounds[Math.floor(Math.random()*state.sounds.length)];
        if(sound){const audio=getAudio(sound.url);audio.volume=.42;audio.play().catch(()=>{});return;}
        if(fallback){fallback.pause();fallback.currentTime=0;fallback.volume=.42;fallback.play().catch(()=>{});}
    };
    window.quizSoundPlayer=state;
})();
