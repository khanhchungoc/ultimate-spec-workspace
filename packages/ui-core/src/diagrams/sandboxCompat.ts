/**
 * Runs before any page script in the preview frame. The frame has an opaque origin and a srcdoc
 * address, so `history.pushState`/`replaceState` with a URL, the storages and `document.cookie`
 * throw `SecurityError`, which stops the page's script and leaves the page blank.
 * Storage here is kept in memory only; cookies are dropped. Of a URL, only query and hash are kept.
 */
export const SANDBOX_COMPAT_SCRIPT = `<script data-sb-compat-script>(function(){
var def=Object.defineProperty,own=Object.prototype.hasOwnProperty;
function wrap(k){var f=history[k];history[k]=function(s,t,u){try{return f.apply(history,arguments);}catch(e){
if(!e||e.name!=='SecurityError')throw e;
if(location.protocol==='about:'){var x=String(u),i=x.indexOf('#'),h=i<0?'':x.slice(i),q=i<0?x:x.slice(0,i);
if(i===0)q=location.href.split('#')[0];
var j=q.indexOf('?');
try{return f.call(history,s,t,'about:srcdoc'+(j<0?'':q.slice(j))+h);}catch(y){}}
return f.call(history,s,t);}};}
function memory(){var o,p={},m={
getItem:function(k){return own.call(o,k)?o[k]:null;},
setItem:function(k,v){def(o,k,{value:String(v),enumerable:true,writable:true,configurable:true});},
removeItem:function(k){if(own.call(o,k))delete o[k];},
clear:function(){Object.keys(o).forEach(m.removeItem);},
key:function(i){var a=Object.keys(o),n=i>>>0;return n<a.length?a[n]:null;}};
Object.keys(m).forEach(function(k){def(p,k,{value:m[k]});});
def(p,'length',{get:function(){return Object.keys(o).length;}});
o=Object.create(p);
return new Proxy(o,{get:function(t,k){return own.call(p,k)?p[k]:t[k];},
set:function(t,k,v){if(typeof k==='symbol')t[k]=v;else m.setItem(k,v);return true;}});}
try{wrap('pushState');wrap('replaceState');}catch(e){}
['localStorage','sessionStorage'].forEach(function(n){try{void window[n];}catch(e){
try{def(window,n,{configurable:true,value:memory()});}catch(x){}}});
try{void document.cookie;}catch(e){try{def(document,'cookie',{configurable:true,get:function(){return'';},set:function(){}});}catch(x){}}
})();</script>`;
