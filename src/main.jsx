import React,{useReducer,useState,useEffect,useLayoutEffect,useRef,useContext,createContext} from "react";
import {createRoot} from "react-dom/client";
import interact from "interactjs";
import "./index.css";
import "./theme.css";

/* ---------- Component registry (dynamic rendering) ---------- */
const PLACEHOLDER="data:image/svg+xml,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="300"><rect width="600" height="300" fill="#cbd5e1"/><text x="300" y="158" text-anchor="middle" font-family="sans-serif" font-size="28" fill="#475569">Image</text></svg>');
const ICONS={Heading:"📜",Text:"🪶",Image:"🔮",Button:"⚔️",Card:"🃏",Container:"🏰"};
const uid=()=>"n"+Math.random().toString(36).slice(2,9);
const REG={
  Heading:{tag:"h2",props:{text:"Your heading"},style:{fontSize:32,color:"#5a3410"}},
  Text:{tag:"p",props:{text:"Write something here."},style:{fontSize:16,color:"#3b2f20"}},
  Image:{tag:"img",props:{src:PLACEHOLDER,alt:"Placeholder"},style:{}},
  Button:{tag:"a",props:{text:"Click me",href:"#"},style:{fontSize:15,color:"#ffffff",background:"#8a5a14",padding:10,borderRadius:8}},
  Card:{tag:"div",box:true,style:{background:"#e9d8a6",padding:16,gap:8,borderRadius:12},kids:["Heading","Text"]},
  Container:{tag:"div",box:true,style:{padding:16,gap:12,direction:"column"}},
};
const create=type=>{const d=REG[type];return{id:uid(),type,props:{...d.props},style:{...d.style},children:(d.kids||[]).map(create)}};
const emptyPage=()=>({id:"root",type:"Container",props:{},style:{background:"#f4e8c8",padding:24,gap:12},children:[]});

/* ---------- Tree helpers (recursive) ---------- */
const find=(n,id)=>n.id===id?n:n.children.reduce((a,c)=>a||find(c,id),null);
const parentOf=(n,id)=>n.children.some(c=>c.id===id)?n:n.children.reduce((a,c)=>a||parentOf(c,id),null);
const map=(n,id,fn)=>n.id===id?fn(n):{...n,children:n.children.map(c=>map(c,id,fn))};
const remove=(n,id)=>({...n,children:n.children.filter(c=>c.id!==id).map(c=>remove(c,id))});
const insert=(t,pid,i,node)=>map(t,pid,p=>({...p,children:[...p.children.slice(0,i),node,...p.children.slice(i)]}));
const clone=n=>({...n,id:uid(),children:n.children.map(clone)});

/* ---------- Reducer with history ---------- */
function edit(t,a){
  switch(a.type){
    case"ADD":return insert(t,a.parentId,a.index,a.node);
    case"MOVE":{const node=find(t,a.id);if(!node||find(node,a.parentId))return t;
      const old=parentOf(t,a.id),from=old.children.indexOf(node);
      const i=old.id===a.parentId&&from<a.index?a.index-1:a.index;
      return insert(remove(t,a.id),a.parentId,i,node)}
    case"UPDATE":return map(t,a.id,n=>({...n,props:{...n.props,...a.props},style:{...n.style,...a.style}}));
    case"DELETE":return remove(t,a.id);
    case"LOAD":return a.tree;
    default:return t;
  }
}
function reducer(s,a){
  if(a.type==="UNDO")return s.past.length?{past:s.past.slice(0,-1),present:s.past.at(-1),future:[s.present,...s.future]}:s;
  if(a.type==="REDO")return s.future.length?{past:[...s.past,s.present],present:s.future[0],future:s.future.slice(1)}:s;
  const present=edit(s.present,a);
  if(present===s.present)return s;
  const t=Date.now(),merge=a.tag&&a.tag===s.tag&&t-s.t<1000;  // group typing/resizing into one undo step
  return{past:merge?s.past:[...s.past,s.present].slice(-60),present,future:[],tag:a.tag,t};
}

/* ---------- Styles + export ---------- */
function toStyle(n){
  const{direction,width,height,...s}=n.style;
  if(width){s.width=width;s.maxWidth="100%";s.flex="0 0 auto"}
  if(height)s[n.type==="Image"?"height":"minHeight"]=height;
  return s;
}
const cls=n=>[REG[n.type].box&&"box",n.style.direction==="row"&&"row",n.type.toLowerCase(),"n-"+n.id].filter(Boolean).join(" ");
const BASE=`.page{container-type:inline-size;font-family:system-ui,sans-serif;background:#fff;color:#111827}
.page *{box-sizing:border-box;margin:0;overflow-wrap:anywhere}
.page .heading{font-family:Cinzel,Georgia,serif}
.page .box{display:flex;flex-direction:column}
.page .row{flex-direction:row}
.page .row>*{flex:1 1 0;min-width:0}
.page img{display:block;max-width:100%;object-fit:cover}
.page .button{align-self:flex-start;text-decoration:none}
@container (max-width:600px){.page .row{flex-direction:column}.page .row>*{flex:0 0 auto!important}}`;
const esc=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
function toHTML(n,d=2){
  const pad="  ".repeat(d),tag=REG[n.type].tag,c=`class="${cls(n)}"`;
  if(tag==="img")return`${pad}<img ${c} src="${esc(n.props.src)}" alt="${esc(n.props.alt)}">`;
  const inner=REG[n.type].box?"\n"+n.children.map(k=>toHTML(k,d+1)).join("\n")+"\n"+pad:esc(n.props.text);
  return`${pad}<${tag} ${c}${tag==="a"?` href="${esc(n.props.href)}"`:""}>${inner}</${tag}>`;
}
function toCSS(n){
  const rules=Object.entries(toStyle(n)).filter(([,v])=>v!==""&&v!=null)
    .map(([k,v])=>`  ${k.replace(/[A-Z]/g,m=>"-"+m.toLowerCase())}: ${typeof v==="number"?v+"px":v};`);
  return[`.page .n-${n.id} {\n${rules.join("\n")}\n}`,...n.children.map(toCSS)].join("\n");
}

/* ---------- Custom hooks ---------- */
function useSavedDesigns(){
  const read=()=>{try{return JSON.parse(localStorage.getItem("wb:designs"))||{}}catch{return{}}};
  const[designs,setDesigns]=useState(read);
  const save=(name,tree)=>{const next={...read(),[name]:tree};
    try{localStorage.setItem("wb:designs",JSON.stringify(next));setDesigns(next);return true}catch{return false}};
  return[designs,save];
}
function useDragDrop(tree,dispatch,select,dragged){
  const[drag,setDrag]=useState(null);
  const ref=useRef();ref.current=tree;
  useEffect(()=>{
    let drop=null;
    const locate=(x,y,movingId)=>{
      const el=document.elementFromPoint(x,y)?.closest(".canvas [data-node]");
      if(!el)return null;
      const t=ref.current,node=find(t,el.dataset.node),r=el.getBoundingClientRect();
      const edge=Math.min(x-r.left,r.right-x,y-r.top,r.bottom-y)<8;
      let parent,index,line;
      if(REG[node.type].box&&(node.id==="root"||!edge)){
        parent=node;const row=getComputedStyle(el).flexDirection==="row";
        const kids=[...el.children];
        index=kids.findIndex(k=>{const b=k.getBoundingClientRect();return row?x<b.left+b.width/2:y<b.top+b.height/2});
        if(index<0)index=kids.length;
        const b=(kids[index]||kids.at(-1))?.getBoundingClientRect(),end=index===kids.length;
        line=!b?{left:r.left+8,top:r.top+8,width:r.width-16,height:3}
          :row?{left:end?b.right:b.left-3,top:b.top,width:3,height:b.height}
          :{left:b.left,top:end?b.bottom:b.top-3,width:b.width,height:3};
      }else{
        parent=parentOf(t,node.id);
        const row=parent.style.direction==="row"&&getComputedStyle(el.parentElement).flexDirection==="row";
        const after=row?x>r.left+r.width/2:y>r.top+r.height/2;
        index=parent.children.indexOf(node)+(after?1:0);
        line=row?{left:after?r.right:r.left-3,top:r.top,width:3,height:r.height}:{left:r.left,top:after?r.bottom:r.top-3,width:r.width,height:3};
      }
      const moving=movingId&&find(t,movingId);
      return moving&&find(moving,parent.id)?null:{parentId:parent.id,index,line};
    };
    const it=interact('.pal, .canvas [data-node]:not([data-node="root"])').draggable({listeners:{
      start(){dragged.current=true},
      move(e){const{type,node}=e.target.dataset,{x,y}=e.client;
        drop=locate(x,y,node);
        setDrag({x,y,label:type||find(ref.current,node)?.type,line:drop?.line})},
      end(e){const{type,node}=e.target.dataset;
        if(drop){const{parentId,index}=drop;
          if(type){const n=create(type);dispatch({type:"ADD",node:n,parentId,index});select(n.id)}
          else dispatch({type:"MOVE",id:node,parentId,index})}
        drop=null;setDrag(null);setTimeout(()=>dragged.current=false,50)},
    }});
    return()=>it.unset();
  },[]);
  return drag;
}
function useResize(selected,dispatch){
  useEffect(()=>{
    let w,h,tag;
    const it=interact(".handle").draggable({listeners:{
      start(){const el=document.querySelector(".canvas .sel");w=el.offsetWidth;h=el.offsetHeight;tag="size"+Date.now()},
      move(e){w+=e.dx;h+=e.dy;dispatch({type:"UPDATE",id:selected,tag,style:{width:Math.max(40,Math.round(w)),height:Math.max(20,Math.round(h))}})},
    }});
    return()=>it.unset();
  },[selected]);
}
function useShortcuts(selected,dispatch){
  useEffect(()=>{
    const key=e=>{
      if(/INPUT|TEXTAREA|SELECT/.test(e.target.tagName))return;
      const k=e.key.toLowerCase(),mod=e.ctrlKey||e.metaKey;
      if(mod&&(k==="z"||k==="y")){e.preventDefault();dispatch({type:k==="y"||e.shiftKey?"REDO":"UNDO"})}
      if((k==="delete"||k==="backspace")&&selected&&selected!=="root")dispatch({type:"DELETE",id:selected});
    };
    addEventListener("keydown",key);return()=>removeEventListener("keydown",key);
  },[selected]);
}

/* ---------- Components ---------- */
const Builder=createContext();

function Node({node}){  // recursive renderer
  const{selected,select}=useContext(Builder);
  const Tag=REG[node.type].tag;
  const common={"data-node":node.id,className:cls(node)+(selected===node.id?" sel":""),style:toStyle(node),
    onClick:e=>{e.preventDefault();e.stopPropagation();select(node.id)}};
  if(Tag==="img")return<img {...common} src={node.props.src} alt={node.props.alt} draggable="false"/>;
  return<Tag {...common} {...(Tag==="a"?{href:node.props.href,draggable:false}:{})}>
    {REG[node.type].box?node.children.map(c=><Node key={c.id} node={c}/>):node.props.text}
  </Tag>;
}

function Properties(){
  const{tree,selected,select,dispatch}=useContext(Builder);
  const n=selected&&find(tree,selected);
  if(!n)return<aside className="props">Select an element to edit it.</aside>;
  const set=(group,key,value)=>dispatch({type:"UPDATE",id:n.id,tag:n.id+key,[group]:{[key]:value}});
  const field=(label,key,group="style",type="number")=><label key={key}>{label}
    <input type={type} min="0" value={n[group][key]??""} onChange={e=>set(group,key,type==="number"&&e.target.value!==""?+e.target.value:e.target.value)}/></label>;
  const color=(label,key)=><label key={key}>{label}<input type="color" value={n.style[key]||(key==="color"?"#111827":"#ffffff")} onChange={e=>set("style",key,e.target.value)}/></label>;
  const pick=(label,key,options)=><label>{label}<select value={n.style[key]||options[0]} onChange={e=>set("style",key,e.target.value)}>{options.map(o=><option key={o}>{o}</option>)}</select></label>;
  const upload=e=>{const f=e.target.files[0];if(!f)return;const r=new FileReader();r.onload=()=>set("props","src",r.result);r.readAsDataURL(f)};
  const parent=parentOf(tree,n.id);
  return<aside className="props">
    <b>{n.id==="root"?"Page":n.type}</b>
    {"text" in n.props&&<label>Text<textarea rows="3" value={n.props.text} onChange={e=>set("props","text",e.target.value)}/></label>}
    {n.type==="Button"&&field("Link","href","props","text")}
    {n.type==="Image"&&<>{field("Image URL","src","props","text")}<label>Upload<input type="file" accept="image/*" onChange={upload}/></label>{field("Alt text","alt","props","text")}</>}
    {field("Font size","fontSize")}{color("Text color","color")}{color("Background","background")}
    {pick("Align","textAlign",["left","center","right"])}
    {REG[n.type].box&&<>{pick("Layout","direction",["column","row"])}{field("Gap","gap")}</>}
    {field("Padding","padding")}{field("Margin","margin")}{field("Corner radius","borderRadius")}
    {field("Width","width")}{field("Height","height")}
    {parent&&<>
      <button onClick={()=>select(parent.id)}>Select parent</button>
      <button onClick={()=>{const c=clone(n);dispatch({type:"ADD",node:c,parentId:parent.id,index:parent.children.indexOf(n)+1});select(c.id)}}>Duplicate</button>
      <button onClick={()=>{dispatch({type:"DELETE",id:n.id});select(null)}}>Delete</button>
    </>}
  </aside>;
}

function Handle(){
  const{selected,tree,device}=useContext(Builder);
  const[pos,setPos]=useState(null);
  const measure=()=>{const r=selected!=="root"&&document.querySelector(".canvas .sel")?.getBoundingClientRect();
    setPos(p=>!r?null:p&&p.left===r.right-8&&p.top===r.bottom-8?p:{left:r.right-8,top:r.bottom-8})};
  useLayoutEffect(measure,[selected,tree,device]);
  useEffect(()=>{addEventListener("scroll",measure,true);addEventListener("resize",measure);
    return()=>{removeEventListener("scroll",measure,true);removeEventListener("resize",measure)}},[selected]);
  return<div className="handle" title="Drag to resize" style={pos||{display:"none"}}/>;
}

function ExportModal({onClose}){
  const{tree}=useContext(Builder);
  const[tab,setTab]=useState("HTML"),[copied,setCopied]=useState("");
  const area=useRef();
  const code=tab==="HTML"
    ?`<!doctype html>\n<html lang="en">\n<head>\n  <meta charset="utf-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1">\n  <title>My page</title>\n  <link rel="stylesheet" href="styles.css">\n</head>\n<body>\n  <div class="page">\n${toHTML(tree)}\n  </div>\n</body>\n</html>`
    :`@import url("https://fonts.googleapis.com/css2?family=Cinzel:wght@500;700&display=swap");\nbody { margin: 0; }\n${BASE}\n${toCSS(tree)}`;
  const copy=()=>navigator.clipboard.writeText(code).then(()=>setCopied("Copied"),()=>{area.current.select();setCopied("Press Ctrl+C")});
  return<div className="modal"><div>
    <div>{["HTML","CSS"].map(t=><button key={t} className={t===tab?"on":""} onClick={()=>{setTab(t);setCopied("")}}>{t==="HTML"?"index.html":"styles.css"}</button>)} <button onClick={copy}>Copy</button> <button onClick={onClose}>Close</button> {copied}</div>
    <textarea ref={area} readOnly value={code}/>
  </div></div>;
}

const WIDTHS={Desktop:"100%",Tablet:768,Mobile:375};
function App(){
  const[history,dispatch]=useReducer(reducer,null,()=>({past:[],present:emptyPage(),future:[]}));
  const tree=history.present;
  const[selected,select]=useState(null),[device,setDevice]=useState("Desktop"),[exporting,setExporting]=useState(false);
  const[name,setName]=useState("My design"),[status,setStatus]=useState("");
  const[designs,save]=useSavedDesigns();
  const dragged=useRef(false);
  const userSelect=id=>{if(!dragged.current)select(id)};
  const drag=useDragDrop(tree,dispatch,select,dragged);
  useResize(selected,dispatch);
  useShortcuts(selected,dispatch);
  const addByClick=type=>{if(dragged.current)return;
    const s=selected&&find(tree,selected),p=s&&REG[s.type].box?s:tree,n=create(type);
    dispatch({type:"ADD",node:n,parentId:p.id,index:p.children.length});select(n.id)};
  const load=t=>{dispatch({type:"LOAD",tree:t});select(null)};

  return<Builder.Provider value={{tree,selected,select:userSelect,dispatch,device}}>
    <div className="app">
      <header>
        {Object.keys(WIDTHS).map(d=><button key={d} className={d===device?"on":""} onClick={()=>setDevice(d)}>{d}</button>)}
        <button disabled={!history.past.length} onClick={()=>dispatch({type:"UNDO"})}>Undo</button>
        <button disabled={!history.future.length} onClick={()=>dispatch({type:"REDO"})}>Redo</button>
        <input aria-label="Design name" value={name} onChange={e=>setName(e.target.value)}/>
        <button onClick={()=>setStatus(save(name.trim()||"Untitled",tree)?"Saved":"Could not save: storage is full or blocked")}>Save</button>
        <select value="" onChange={e=>{load(designs[e.target.value]);setName(e.target.value)}}>
          <option value="" disabled>Load…</option>{Object.keys(designs).map(k=><option key={k}>{k}</option>)}
        </select>
        <button onClick={()=>load(emptyPage())}>Clear</button>
        <button onClick={()=>setExporting(true)}>Export code</button>
        <span>{status}</span>
      </header>
      <div className="main">
        <aside>
          <b>Components</b>
          {Object.keys(REG).map(t=><button key={t} className="pal" data-type={t} onClick={()=>addByClick(t)}>{ICONS[t]} {t}</button>)}
          <small>Drag onto the page, or click to add.</small>
        </aside>
        <div className="stage" onClick={()=>userSelect(null)}>
          <style>{BASE}</style>
          <div className="canvas page" style={{width:WIDTHS[device]}}><Node node={tree}/></div>
        </div>
        <Properties/>
      </div>
    </div>
    <Handle/>
    {drag&&<><div className="ghost" style={{left:drag.x+10,top:drag.y+10}}>{drag.label}</div>{drag.line&&<div className="line" style={drag.line}/>}</>}
    {exporting&&<ExportModal onClose={()=>setExporting(false)}/>}
  </Builder.Provider>;
}
createRoot(document.getElementById("root")).render(<App/>);
