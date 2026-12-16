/* V78 : présentation d'ouverture, trois écrans de 3 secondes (modèle fourni par la gérante).
   Couvre l'écran de démarrage pendant que l'application se charge dessous, puis s'efface après le troisième écran.
   Passée directement quand l'application est ouverte sur une page précise (notification, raccourci). */
(function(){
  'use strict';
  var root=document.getElementById('bootStory');if(!root)return;
  if((location.hash||'').replace(/^#\/?/,'')){root.remove();return}
  var DURATION=3000;
  var slides=[].slice.call(root.querySelectorAll('.ob-slide')),TOTAL=slides.length;
  var surface=document.getElementById('obSurface');
  var current=0,elapsed=0,start=0,playing=true,done=false,raf=0;
  var now=function(){return window.performance&&performance.now?performance.now():Date.now()};

  function render(index){
    current=Math.max(0,Math.min(index,TOTAL-1));
    slides.forEach(function(slide,i){
      var on=i===current;
      slide.classList.toggle('is-active',on);
      slide.setAttribute('aria-hidden',on?'false':'true');
      slide.inert=!on;
      [].forEach.call(slide.querySelectorAll('.ob-pill'),function(pill,p){
        pill.classList.toggle('is-on',p===current);
        pill.firstElementChild.style.width=p<current?'100%':'0%';
      });
    });
    root.setAttribute('data-slide',String(current));
    elapsed=0;start=now();
  }
  function progress(ratio){
    var fill=slides[current].querySelector('.ob-pill[data-goto="'+current+'"] .ob-pill-fill');
    if(fill)fill.style.width=Math.min(100,ratio*100)+'%';
  }
  function tick(t){
    if(done)return;
    if(playing){
      var total=elapsed+(t-start);
      progress(Math.min(total/DURATION,1));
      if(total>=DURATION){if(current<TOTAL-1)render(current+1);else return finish()}
    }
    raf=requestAnimationFrame(tick);
  }
  function goTo(i){if(done||i<0||i>=TOTAL)return;render(i)}
  function next(){if(current<TOTAL-1)goTo(current+1);else finish()}
  function finish(){
    if(done)return;done=true;cancelAnimationFrame(raf);
    root.classList.add('is-leaving');
    document.removeEventListener('keydown',onKey);document.removeEventListener('visibilitychange',onVis);
    setTimeout(function(){root.remove()},480);
  }
  function onKey(e){if(e.key==='ArrowRight')next();else if(e.key==='ArrowLeft')goTo(current-1);else if(e.key==='Escape')finish()}
  function onVis(){
    if(done)return;
    if(document.hidden){if(playing){elapsed+=now()-start;playing=false;root.classList.add('is-paused')}}
    else{playing=true;start=now();root.classList.remove('is-paused')}
  }
  root.addEventListener('click',function(e){
    var pill=e.target.closest('.ob-pill');if(pill){goTo(+pill.getAttribute('data-goto'));return}
    if(e.target.closest('.ob-skip')){finish();return}
    var btn=e.target.closest('.ob-cta');if(!btn)return;
    if(btn.getAttribute('data-action')==='finish')finish();else next();
  });
  var x0=0,y0=0,tracking=false;
  surface.addEventListener('touchstart',function(e){tracking=true;x0=e.changedTouches[0].screenX;y0=e.changedTouches[0].screenY},{passive:true});
  surface.addEventListener('touchend',function(e){
    if(!tracking)return;tracking=false;
    var dx=e.changedTouches[0].screenX-x0,dy=e.changedTouches[0].screenY-y0;
    if(Math.abs(dx)>45&&Math.abs(dx)>Math.abs(dy)){if(dx<0)next();else goTo(current-1)}
  },{passive:true});
  document.addEventListener('keydown',onKey);document.addEventListener('visibilitychange',onVis);
  render(0);
  raf=requestAnimationFrame(tick);
})();
