/* V77 : présentation d'ouverture, trois écrans animés de 3 secondes chacun.
   Couvre l'écran de démarrage pendant que l'application se charge dessous.
   Passée directement quand l'application est ouverte sur une page précise (notification, raccourci). */
(function(){
  'use strict';
  var root=document.getElementById('bootStory');if(!root)return;
  var h=(location.hash||'').replace(/^#\/?/,'');
  if(h){root.remove();return}
  var slides=[].slice.call(root.querySelectorAll('.bst-slide')),N=slides.length,DUR=3000;
  var btn=root.querySelector('.bst-next'),calm=!!(window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches);
  var i=0,timer=null,started=0,remain=DUR,done=false;
  function setSlide(n){
    slides.forEach(function(s,k){
      var on=k===n;
      if(on){s.classList.remove('is-active');void s.offsetWidth}
      s.classList.toggle('is-active',on);s.classList.toggle('is-past',k<n);
      s.setAttribute('aria-hidden',on?'false':'true');s.inert=!on;
    });
    i=n;root.setAttribute('data-slide',String(n));
    btn.textContent=n===N-1?'Commencer':'Continuer';
    run(DUR);
  }
  function run(ms){clearTimeout(timer);remain=ms;started=Date.now();timer=setTimeout(next,ms)}
  function next(){if(done)return;if(i>=N-1)return finish();setSlide(i+1)}
  function prev(){if(done||i===0)return;setSlide(i-1)}
  function finish(){
    if(done)return;done=true;clearTimeout(timer);
    root.classList.add('is-leaving');
    document.removeEventListener('keydown',onKey);document.removeEventListener('visibilitychange',onVis);
    setTimeout(function(){root.remove()},calm?160:460);
  }
  function onVis(){
    if(done)return;
    if(document.hidden){clearTimeout(timer);remain=Math.max(400,remain-(Date.now()-started));root.classList.add('is-paused')}
    else{root.classList.remove('is-paused');run(remain)}
  }
  function onKey(e){if(e.key==='ArrowRight')next();else if(e.key==='ArrowLeft')prev();else if(e.key==='Escape')finish()}
  btn.addEventListener('click',next);
  root.querySelector('.bst-skip').addEventListener('click',finish);
  document.addEventListener('keydown',onKey);document.addEventListener('visibilitychange',onVis);
  var x0=null,y0=0;
  root.addEventListener('pointerdown',function(e){if(e.target.closest('button'))return;x0=e.clientX;y0=e.clientY});
  root.addEventListener('pointerup',function(e){if(x0===null)return;var dx=e.clientX-x0,dy=e.clientY-y0;x0=null;if(Math.abs(dx)>50&&Math.abs(dx)>Math.abs(dy))(dx<0?next:prev)()});
  slides.forEach(function(s,k){if(k)s.inert=true});
  run(DUR);
})();
