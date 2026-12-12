(() => {
    const emojis=["🎉","✨","👏","💯","🥳","⭐"];
    const between=(min,max)=>min+Math.random()*(max-min);
    function burst(optionBox){
        if(window.matchMedia("(prefers-reduced-motion: reduce)").matches){optionBox.classList.add("reduced-correct");return;}
        const rect=optionBox.getBoundingClientRect(),originX=rect.left+rect.width/2,originY=rect.top+rect.height/2;
        const styles=["fountain","burst","spiral","crown"],style=styles[Math.floor(Math.random()*styles.length)],count=12+Math.floor(Math.random()*9);
        for(let i=0;i<count;i++){
            const particle=document.createElement("span");particle.className="emoji-particle "+style;particle.textContent=emojis[Math.floor(Math.random()*emojis.length)];
            let angle,distance,gravity,duration,delay;
            if(style==="fountain"){angle=-Math.PI/2+between(-.82,.82);distance=between(95,185);gravity=between(45,100);duration=between(950,1250);delay=between(0,240);}
            else if(style==="crown"){angle=Math.PI+Math.random()*Math.PI;distance=between(80,155);gravity=between(18,42);duration=between(900,1150);delay=between(0,150);}
            else if(style==="spiral"){angle=Math.random()*Math.PI*2;distance=between(90,165);gravity=between(20,48);duration=between(1000,1300);delay=between(0,180);}
            else{angle=Math.random()*Math.PI*2;distance=between(70,145);gravity=between(20,40);duration=between(800,1000);delay=between(0,120);}
            const endX=Math.cos(angle)*distance,endY=Math.sin(angle)*distance;let midX=endX*.48,midY=endY*.48;
            if(style==="fountain")midY-=between(18,42);
            if(style==="spiral"){const swirl=between(22,48)*(Math.random()<.5?-1:1);midX+=-Math.sin(angle)*swirl;midY+=Math.cos(angle)*swirl;}
            const values={"--origin-x":originX+"px","--origin-y":originY+"px","--tx":endX+"px","--ty":endY+"px","--mid-x":midX+"px","--mid-y":midY+"px","--gravity":gravity+"px","--rot":between(-180,180)+"deg","--size":between(18,28)+"px","--delay":delay+"ms","--duration":duration+"ms"};
            Object.entries(values).forEach(([key,value])=>particle.style.setProperty(key,value));document.body.appendChild(particle);
            window.setTimeout(()=>particle.remove(),delay+duration+250);
        }
    }
    window.quizEffects={burst};
})();
