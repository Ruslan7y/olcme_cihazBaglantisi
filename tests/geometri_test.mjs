import * as g from '../web/js/geometry.js';
// bagimsiz referans: donus matrisi + acos ; engel: 3B dikdortgen kesisimi
let bad=0,n=0,seen=0; const R=(a,b)=>a+Math.random()*(b-a);
for(let k=0;k<200000;k++){
 const cam={x:R(-5,5),y:R(-5,5),height:R(.5,9),yaw:R(0,360),tilt:R(0,90)},m={hfov:R(20,115),vfov:R(15,90),range:R(5,40)};
 const p=[R(-20,20),R(-20,20),R(0,2)], S=[R(-9,9),R(-9,9),R(-9,9),R(-9,9)],L=[R(-9,9),R(-9,9),R(-9,9),R(-9,9),R(0,2),R(2,6)];
 const segs=Float64Array.from(S);segs.low=Float64Array.from(L);
 const got=g.seesPoint(cam,m,...p,segs);
 const y=cam.yaw*Math.PI/180,t=cam.tilt*Math.PI/180;let v=[p[0]-cam.x,p[1]-cam.y,p[2]-cam.height];
 // Rz(-yaw) sonra Ry ile egimi geri al
 let a=[v[0]*Math.cos(-y)-v[1]*Math.sin(-y),v[0]*Math.sin(-y)+v[1]*Math.cos(-y),v[2]];
 let b=[a[0]*Math.cos(t)-a[2]*Math.sin(t),a[1],a[0]*Math.sin(t)+a[2]*Math.cos(t)];
 const len=Math.hypot(...b),th=Math.acos(b[0]/len)*180/Math.PI,phi=Math.atan2(b[2],b[1]);
 let ok=Math.hypot(v[0],v[1])<=m.range&&Math.abs(th*Math.cos(phi))<=m.hfov/2&&Math.abs(th*Math.sin(phi))<=m.vfov/2;
 const cross=(q,z0,z1)=>{const nx=q[3]-q[1],ny=-(q[2]-q[0]);const s0=(cam.x-q[0])*nx+(cam.y-q[1])*ny,s1=(p[0]-q[0])*nx+(p[1]-q[1])*ny;if(s0*s1>=0)return false;const u=s0/(s0-s1);const X=cam.x+v[0]*u,Y=cam.y+v[1]*u,Z=cam.height+v[2]*u;const w=((X-q[0])*(q[2]-q[0])+(Y-q[1])*(q[3]-q[1]))/((q[2]-q[0])**2+(q[3]-q[1])**2);return w>=0&&w<=1&&Z>z0&&Z<z1};
 if(cross(S,-99,99)||cross(L,L[4],L[5]))ok=false;
 n++;seen+=ok;if(ok!==got)bad++;
}
console.log({n,seen,bad});
// rangeAt ve lowShadows
let b2=0,c2=0;for(let k=0;k<20000;k++){const cam={x:0,y:0,height:R(1.2,9),yaw:0,tilt:R(0,85)},m={hfov:R(25,115),vfov:R(15,85),range:30},off=R(-180,180),r=g.rangeAt(cam,m,off,1),d=R(.05,30);const s=g.inFrame(cam,m,d*Math.cos(off*g.DEG),d*Math.sin(off*g.DEG),1-cam.height);const e=!!r&&d>=r[0]&&d<=r[1];c2++;if(s!==e)b2++}
console.log('rangeAt',{c2,b2});
let b3=0,c3=0;for(let k=0;k<3000;k++){const H=R(1.5,8),segs=new Float64Array(0);const z=R(0,3);segs.low=Float64Array.from([R(-6,6),R(-6,6),R(-6,6),R(-6,6),z,z+R(.2,3)]);const f=g.lowShadows(0,0,H,1,30,segs);for(let j=0;j<30;j++){const x=R(-20,20),y=R(-20,20);const A=g.sightBlocked(0,0,H,x,y,1,segs),B=!!(f&&f(x,y,Math.hypot(x,y)));c3++;if(A!==B)b3++}}
console.log('golge',{c3,b3});
