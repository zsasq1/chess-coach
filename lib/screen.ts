/**
 * Сайт с домашнего экрана iPhone. После перезагрузки страницы iOS 27 даёт ей экран без нижней полосы высотой
 * со строку часов и возвращает полосу, только если страница выше этого места. Скрипт просит весь экран
 * и сообщает стилям: --window — высота экрана, --view — сколько досталось странице (см. начало globals.css).
 * Если полосу за две секунды не вернули, data-cut убирает лишнюю прокрутку. Просим снова, когда размер
 * меняется, клавиатура закрывается или игрок возвращается на сайт.
 * Если страница перезагрузилась в фоне, iOS 27 иногда открывает её сдвинутой вниз на ту же строку часов: ставим на место.
 * navigator.standalone бывает true только с домашнего экрана iPhone и iPad: в браузере скрипт ничего не делает.
 */
export const screenScript = (): string => `if(navigator.standalone)(function(){
var root=document.documentElement,style=root.style,seen=visualViewport,timer;
function fit(){
clearTimeout(timer);
if(style.getPropertyValue("--window")!==outerHeight+"px"){style.removeProperty("--window");style.removeProperty("--view")}
var lost=outerHeight-innerHeight,keyboard=outerHeight-seen.height*seen.scale>100;
if(lost<0||keyboard)return;
style.setProperty("--window",outerHeight+"px");style.setProperty("--view",innerHeight+"px");
root.removeAttribute("data-cut");
if(lost)timer=setTimeout(function(){root.setAttribute("data-cut","")},2000);
if(scrollY<0)scrollTo(0,0)}
["DOMContentLoaded","pageshow","resize","orientationchange"].forEach(function(name){addEventListener(name,fit)});
seen.addEventListener("resize",fit);
document.addEventListener("visibilitychange",function(){if(!document.hidden)fit()});
})()`;
