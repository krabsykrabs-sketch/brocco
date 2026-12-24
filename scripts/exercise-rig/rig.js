// ---- vectors ----------------------------------------------------------------
const V = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s], dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(...a), norm: (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); },
  mix: (a, b, t) => a.map((x, i) => x + (b[i] - x) * t),
  at: (o, ...ps) => ps.reduce((r, [d, s]) => V.add(r, V.mul(d, s)), o),
  rot: (v, axis, deg) => { const t = (deg * Math.PI) / 180, k = V.norm(axis), c = Math.cos(t), s = Math.sin(t); return V.at([0, 0, 0], [v, c], [V.cross(k, v), s], [k, V.dot(k, v) * (1 - c)]); },
};
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;

// ---- body -------------------------------------------------------------------
const L = { upper: 0.28, fore: 0.25, thigh: 0.42, shin: 0.41 };
/** Middle joint of a two-bone limb whose ends are fixed, bending towards `pole`. */
function ik(root, end, l1, l2, pole) {
  let d = V.sub(end, root), len = V.len(d); const max = (l1 + l2) * 0.9995;
  if (len > max) { end = V.at(root, [V.norm(d), max]); d = V.sub(end, root); len = max; }
  const u = V.norm(d), a = (l1 * l1 - l2 * l2 + len * len) / (2 * len), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const side = V.norm(V.at(pole, [u, -V.dot(pole, u)]));
  return [V.at(root, [u, a], [side, h]), end];
}
/** Pose → joint positions. Frames are (l = left, u = along the spine, f = forward) with l = u × f. */
function solve(p) {
  const fr = (u, f) => { u = V.norm(u); const l = V.norm(V.cross(u, f)); return { u, l, f: V.cross(l, u) }; };
  const pe = fr(p.pelvis.u, p.pelvis.f), ch = fr(p.chest.u, p.chest.f), up = p.upper ? fr(p.upper.u, p.upper.f) : ch, he = fr(p.head.u, p.head.f), P = p.pelvis.pos;
  const waist = V.at(P, [pe.u, 0.16]), neck = V.at(waist, [ch.u, 0.18], [up.u, 0.15]), rib = V.at(waist, [ch.u, 0.15]);
  const prot = p.prot || 0, lift = p.shoulderLift || 0;
  const J = { P, pe, ch, he, waist, neck, rib, head: V.at(neck, [up.u, 0.06], [he.u, 0.125], [he.f, 0.015]) };
  for (const [s, k] of [[1, "L"], [-1, "R"]]) {
    J["sh" + k] = V.at(neck, [up.l, s * 0.172], [up.u, -0.052 + lift], [up.f, prot]);
    J["hip" + k] = V.at(P, [pe.l, s * 0.088]);
    const h = p["hand" + k], f = p["foot" + k];
    if (h.elbow) { J["el" + k] = h.elbow; J["wr" + k] = h.pos; } else [J["el" + k], J["wr" + k]] = ik(J["sh" + k], h.pos, L.upper, L.fore, h.pole);
    J["hd" + k] = V.norm(h.dir || V.sub(J["wr" + k], J["el" + k])); J["hn" + k] = V.norm(h.n || [0, 1, 0]);
    if (f.knee) { J["kn" + k] = f.knee; J["an" + k] = f.pos; } else [J["kn" + k], J["an" + k]] = ik(J["hip" + k], f.pos, L.thigh, L.shin, f.pole);
    J["td" + k] = V.norm(f.toe); J["fu" + k] = V.norm(f.up || [0, 1, 0]);
  }
  return J;
}

// ---- shaders ----------------------------------------------------------------
const VS = `#version 300 es
in vec2 a; void main(){ gl_Position=vec4(a,0.,1.); }`;
const GEO = `#version 300 es
precision highp float;
layout(location=0) out vec4 o0; layout(location=1) out vec4 o1; layout(location=2) out vec4 o2;
uniform vec2 res; uniform vec3 ro, cr, cu, cf; uniform float zoom;
uniform vec3 P,pu,pl,pf,C,cU,cL,cF,H,hU,hL,hF,waist,neck;
uniform vec3 sh[2],el[2],wr[2],hd[2],hn[2],hip[2],kn[2],an[2],td[2],fu[2];
uniform vec3 bell,bellUp; uniform float bellOn, bare, scap, scapOn;
uniform vec4 matBox; uniform float matOn; uniform vec4 boxS,boxF; // where the figure is on screen, and its shadow on the floor
uniform vec4 hlA[8]; uniform vec4 hlB[8]; uniform int nC,nB; uniform vec4 cA[28],cB[28],bC[6],bH[6]; uniform vec2 cM[28]; uniform vec4 ball; /* props: capsules, boxes; bounding ball of everything */ uniform vec3 sun;
float smin(float a,float b,float k){ float h=max(k-abs(a-b),0.)/k; return min(a,b)-h*h*k*.25; }
float rc(vec3 p,vec3 a,vec3 b,float r1,float r2){ vec3 ba=b-a; float l2=dot(ba,ba),rr=r1-r2,a2=l2-rr*rr,il=1./l2; vec3 pa=p-a; float y=dot(pa,ba),z=y-l2; vec3 q=pa*l2-ba*y; float x2=dot(q,q),y2=y*y*l2,z2=z*z*l2; float k=sign(rr)*rr*rr*x2; if(sign(z)*a2*z2>k) return sqrt(x2+z2)*il-r2; if(sign(y)*a2*y2<k) return sqrt(x2+y2)*il-r1; return (sqrt(x2*a2*il)+y*rr)*il-r1; }
float cap(vec3 p,vec3 a,vec3 b,float r){ vec3 pa=p-a,ba=b-a; return length(pa-ba*clamp(dot(pa,ba)/dot(ba,ba),0.,1.))-r; }
float seg(vec3 p,vec3 a,vec3 b){ vec3 ba=b-a; return dot(p-a,ba)/dot(ba,ba); }
float ell(vec3 p,vec3 r){ float k0=length(p/r),k1=length(p/(r*r)); return k0*(k0-1.)/max(k1,1e-4); }
vec3 loc(vec3 p,vec3 l,vec3 u,vec3 f){ return vec3(dot(p,l),dot(p,u),dot(p,f)); }
float tri(vec2 p,vec2 a,vec2 b,vec2 c){ vec2 e0=b-a,e1=c-b,e2=a-c,v0=p-a,v1=p-b,v2=p-c; vec2 q0=v0-e0*clamp(dot(v0,e0)/dot(e0,e0),0.,1.),q1=v1-e1*clamp(dot(v1,e1)/dot(e1,e1),0.,1.),q2=v2-e2*clamp(dot(v2,e2)/dot(e2,e2),0.,1.); float s=sign(e0.x*e2.y-e0.y*e2.x); vec2 d=min(min(vec2(dot(q0,q0),s*(v0.x*e0.y-v0.y*e0.x)),vec2(dot(q1,q1),s*(v1.x*e1.y-v1.y*e1.x))),vec2(dot(q2,q2),s*(v2.x*e2.y-v2.y*e2.x))); return -sqrt(d.x)*sign(d.y); }
// Shoulder blade outline on the back, in the chest frame. scap = distance of its inner edge from the spine.
float blade(vec3 q){ vec2 p=vec2(abs(q.x)-scap,q.y-.055); float tilt=(scap-.05)*5.; float c=cos(tilt),s=sin(tilt); p=mat2(c,s,-s,c)*p; return tri(p,vec2(0.,.055),vec2(.018,-.085),vec2(.085,.05))-.011; }
float M,Q; // material, part
float props(vec3 p,out vec2 mq){ float d=1e3; mq=vec2(0); float skin=1e3;
  for(int i=0;i<nC;i++){ float c=cap(p,cA[i].xyz,cB[i].xyz+vec3(1e-5),mix(cA[i].w,cB[i].w,clamp(seg(p,cA[i].xyz,cB[i].xyz+vec3(1e-5)),0.,1.))); if(cM[i].x==1.){ skin=smin(skin,c,.022); if(skin<d){d=skin;mq=cM[i];} } else if(c<d){d=c;mq=cM[i];} }
  for(int i=0;i<nB;i++){ vec3 q=abs(p-bC[i].xyz)-bH[i].xyz+.012; float c=length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-.012; if(c<d){d=c;mq=vec2(bC[i].w,60.+float(i));} }
  return d; }
float body(vec3 p,bool id){
  vec3 q=loc(p-C,cL,cU,cF), b=loc(p-P,pl,pu,pf);
  // Far from a body part, its bounding capsule is distance enough: skip the detail.
  float t=cap(p,P,neck,.27);
  if(t<.10){
  float rib=ell(q-vec3(0,.0,.0),vec3(.148,.215,.108));
  float pecs=ell(vec3(abs(q.x)-.065,q.y-.055,q.z-.05),vec3(.085,.075,.06));
  float gird=rc(p,neck-cU*.05+cL*.12,neck-cU*.05-cL*.12,.06,.06);
  float trap=rc(p,neck-cU*.03-cF*.015,neck+cU*.05,.06,.045);
  float ab=ell(loc(p-waist,cL,normalize(cU+pu),cF),vec3(.122,.16,.092));
  float pel=ell(b-vec3(0,.0,.0),vec3(.148,.125,.106));
  float gl=length(vec3(abs(b.x)-.068,b.y+.035,b.z+.05))-.088;
  t=smin(smin(rib,pecs,.05),smin(gird,trap,.05),.07);
  if(scapOn>.5&&q.z<0.) t-=.013*smoothstep(.012,-.022,blade(q));
  t=smin(smin(t,ab,.09),smin(pel,gl,.05),.09);
  }
  float best=1e3; M=0.;Q=0.;
  float limbs=1e3;
  for(int i=0;i<2;i++){
    float ba=min(cap(p,sh[i],el[i],.10),cap(p,el[i],wr[i]+hd[i]*.12,.10));
    if(ba>.08) best=min(best,ba); else {
    float ta=seg(p,sh[i],el[i]);
    float ua=rc(p,sh[i],el[i],.055,.04);
    float sleeve=bare>.5?0.:.010*smoothstep(.50,.485,ta);
    float del=length(p-sh[i])-.058; ua=smin(ua,del,.03);
    float fa=rc(p,el[i],wr[i],.041,.027);
    vec3 h=p-wr[i]; vec3 hs=normalize(cross(hd[i],hn[i])); vec3 k=vec3(dot(h,hs),dot(h,hn[i]),dot(h,hd[i]));
    float palm=ell(k-vec3(0,0,.065),vec3(.040,.020,.062));
    float fing=ell(k-vec3(0,-.004,.125),vec3(.034,.014,.05));
    float th=cap(k,vec3(i==0?.026:-.026,0,.03),vec3(i==0?.055:-.055,-.004,.085),.0115);
    float hand=smin(smin(palm,fing,.02),th,.012);
    float arm=smin(smin(ua,fa,.03),hand,.022)-sleeve;
    t=smin(t,ua-sleeve,.045);
    if(arm<best){best=arm;Q=4.+float(i);M=(ta<.5&&bare<.5&&dot(p-el[i],wr[i]-el[i])<0.)?2.:1.;}
    }
    float bl=min(cap(p,hip[i],kn[i],.125),min(cap(p,kn[i],an[i],.10),cap(p,an[i]-fu[i]*.03,an[i]+td[i]*.11-fu[i]*.03,.13)));
    if(bl>.08) best=min(best,bl); else {
    float tl=seg(p,hip[i],kn[i]);
    float thg=rc(p,hip[i],kn[i],.088,.054);
    float shorts=.013*smoothstep(.62,.605,tl);
    vec3 back=normalize(cross(cross(normalize(kn[i]-an[i]),td[i]),normalize(kn[i]-an[i])));
    float shn=rc(p,kn[i],an[i],.050,.034);
    float cal=ell(loc(p-(mix(kn[i],an[i],.30)-back*.022),normalize(cross(kn[i]-an[i],back)),normalize(kn[i]-an[i]),back),vec3(.046,.115,.046));
    float leg=smin(smin(thg,shn,.03),cal,.03)-shorts;
    t=smin(t,thg-shorts,.05);
    vec3 s=p-an[i]; vec3 sl=normalize(cross(fu[i],td[i])); vec3 k=vec3(dot(s,sl),dot(s,fu[i]),dot(s,td[i]));
    float shoe=smin(ell(k-vec3(0,-.022,-.005),vec3(.043,.058,.062)),ell(k-vec3(0,-.043,.085),vec3(.048,.040,.095)),.05);
    shoe=max(shoe,-(k.y+.075)); shoe=min(shoe,max(cap(p,an[i],an[i]+(kn[i]-an[i])*.13,.043),-(k.y-.0)));
    float sole=max(shoe-.006,k.y+.056);
    if(leg<best){best=leg;Q=6.+float(i);M=(tl<.614&&dot(p-kn[i],an[i]-kn[i])<0.)?3.:1.;}
    float sd=min(shoe,sole); if(sd<best){best=sd;Q=8.+float(i);M=sole<shoe?5.:4.;}
    }
  }
  float d=best; if(t<d+.0005){ d=min(t,d); if(id&&Q<8.){ 
      Q=1.; float hem=b.y-.045; for(int i=0;i<2;i++) if(cap(p,mix(hip[i],kn[i],.22),kn[i],.110)<0.) hem=-1.;
      float tA=1.,tB=1.; for(int i=0;i<2;i++){ if(cap(p,sh[i],el[i],.075)<0.&&seg(p,sh[i],el[i])>.5) tA=0.; if(cap(p,hip[i],kn[i],.11)<0.&&seg(p,hip[i],kn[i])>.614) tB=0.; }
      M=(tA<.5||tB<.5)?1.:(hem<0.?3.:(bare>.5?1.:2.)); if(M>1.5&&M<2.5&&dot(p-neck,cU)>.012&&abs(q.x)<.088) M=1.; } }
  // head
  float bh=min(length(p-H)-.20,cap(p,neck,H,.10));
  if(bh>.08) d=min(d,bh); else {
  vec3 g=loc(p-H,hL,hU,hF);
  float sk=smin(ell(g-vec3(0,.02,-.005),vec3(.078,.092,.094)),ell(g-vec3(0,-.045,.022),vec3(.055,.062,.062)),.05);
  sk=smin(sk,ell(g-vec3(0,-.012,.094),vec3(.012,.018,.016)),.014);
  sk=min(sk,ell(vec3(abs(g.x)-.079,g.y+.0,g.z+.008),vec3(.011,.022,.016)));
  float nk=rc(p,neck-cU*.02,H-hU*.05-hF*.012,.050,.044); 
  float hr=ell(g-vec3(0,.032,-.014),vec3(.088,.093,.098)); hr=max(hr,-(g.y+.012-1.0*(g.z-.018)*step(.018,g.z)*0.+ (-.0)) ); 
  hr=max(ell(g-vec3(0,.030,-.014),vec3(.087,.094,.098)),dot(g-vec3(0,.045,.045),normalize(vec3(0,-.75,1.)))-.012);
  float bun=length(g-vec3(0,.075,-.105))-.040; hr=min(hr,bun);
  float hs=min(smin(sk,nk,.03),1e3);
  if(hs<d){d=hs;Q=2.;M=1.;} if(hr<d){d=hr;Q=3.;M=6.;}
  }
  if(nC+nB>0){ vec2 mq; float pd=props(p,mq); if(pd<d){d=pd;M=mq.x;Q=mq.y;} }
  if(bellOn>.5){ vec3 w=p-bell; float s=length(w)-.088; s=max(s,-(dot(w,-bellUp)*-1.)-.078);
    vec3 ax=vec3(0,0,1); vec3 sd=normalize(cross(bellUp,ax)); vec3 h=vec3(dot(w,ax),dot(w,bellUp),dot(w,sd));
    vec2 hh=vec2(abs(h.x),h.y); float hy=max(0.,.0); float arc=min(length(vec3(h.x-clamp(h.x,-.04,.04),h.y-.148,h.z))-.015, cap(vec3(abs(h.x),h.y,h.z),vec3(.045,.145,0),vec3(.06,.05,0),.015));
    s=min(s,arc); if(s<d){d=s;Q=12.;M=9.;} }
  return d; }
vec2 bnd(vec3 o,vec3 r){ vec3 c=ball.xyz; float R=ball.w; float b=dot(o-c,r),q=dot(o-c,o-c)-R*R,h=b*b-q; if(h<0.) return vec2(-1.); h=sqrt(h); return vec2(-b-h,-b+h); }
float shadow(vec3 o,vec3 l){ vec2 b=bnd(o,l); if(b.y<0.) return 1.; float r=1.,t=max(.02,b.x); for(int i=0;i<34;i++){ float d=body(o+l*t,false); r=min(r,9.*d/t); t+=clamp(d,.012,.12); if(r<.01||t>b.y) break; } return smoothstep(0.,1.,clamp(r,0.,1.)); }
void main(){
  vec2 uv=(gl_FragCoord.xy-.5*res)/res.y; vec3 rd=normalize(cf*zoom+cr*uv.x+cu*uv.y);
  float t=-1.; vec2 b=bnd(ro,rd); if(uv.x<boxS.x||uv.y<boxS.y||uv.x>boxS.z||uv.y>boxS.w) b=vec2(-1.);
  if(b.y>0.){ float s=max(b.x,0.); for(int i=0;i<90;i++){ float d=body(ro+rd*s,false); if(d<.0007){t=s;break;} s+=d*.86; if(s>b.y) break; } }
  o0=vec4(0,1,0,100.); o1=vec4(0,0,1,1); o2=vec4(0);
  // floor and mat
  float tf=rd.y<0.?-ro.y/rd.y:-1.; float fm=8.;
  if(t>0.&&(tf<0.||t<tf+.004)){
    vec3 p=ro+rd*t; body(p,true); float m=M,q=Q; vec2 e=vec2(.0012,-.0012);
    vec3 n=normalize(e.xyy*body(p+e.xyy,false)+e.yyx*body(p+e.yyx,false)+e.yxy*body(p+e.yxy,false)+e.xxx*body(p+e.xxx,false));
    float ao=0.,w=1.; for(int i=1;i<=4;i++){ float h=.018*float(i)*float(i)*.6+.01; float dd=min(body(p+n*h,false),(p+n*h).y); ao+=(h-dd)*w; w*=.62; }
    o0=vec4(n,t); o1=vec4(m,q,dot(n,sun)>0.?shadow(p+n*.006,sun):0.,clamp(1.-ao*5.5,0.,1.));
    float hl=0.; for(int i=0;i<8;i++) if(hlA[i].w>0.) hl=max(hl,hlB[i].w*smoothstep(1.,.35,(cap(p,hlA[i].xyz,hlB[i].xyz,0.))/hlA[i].w));
    vec3 k=loc(p-C,cL,cU,cF); float bl=(scapOn>.5&&k.z<0.&&q<3.5||scapOn>.5&&k.z<0.&&q<5.5&&q>3.5)?smoothstep(.0015,-.0015,blade(k)):0.;
    vec3 g=loc(p-H,hL,hU,hF); float eye=(q>1.5&&q<2.5&&g.z>0.)?smoothstep(.0125,.0095,length(vec2(abs(g.x)-.033,g.y-.008)*vec2(1.,.8))):0.;
    float sp=(scapOn>.5&&k.z<0.&&q<1.5)?smoothstep(.008,.004,abs(k.x))*step(-.35,k.y)*step(k.y,.17)*smoothstep(-.3,.25,sin(k.y*150.)):0.;
    o2=vec4(hl,bl,eye,sp);
  } else if(tf>0.){
    vec3 p=ro+rd*tf; float in1=matOn>.5?1.:0.; vec2 mq=abs(p.xz-matBox.xy)-matBox.zw+.05; float md=length(max(mq,0.))+min(max(mq.x,mq.y),0.)-.05;
    if(matOn>.5&&md<0.) fm=7.;
    float dd=body(p+vec3(0,.02,0),false); float ao=clamp(1.-.62*exp(-max(dd,0.)*16.),0.,1.);
    o0=vec4(0,1,0,tf); o1=vec4(fm,fm==7.?20.:0.,(p.x<boxF.x||p.z<boxF.y||p.x>boxF.z||p.z>boxF.w)?1.:shadow(p+vec3(0,.004,0),sun),ao);
  } }`;
const STY = `#version 300 es
precision highp float; out vec4 o; uniform sampler2D g0,g1,g2; uniform vec2 res; uniform int style; uniform int layer; uniform vec3 sun,cr,cu,cf; uniform float lw; uniform vec3 pal[16];
vec4 G(sampler2D s,vec2 d){ return texelFetch(s,ivec2(clamp(gl_FragCoord.xy+d,vec2(0),res-1.)),0); }
float edge(float w,float ks){ vec4 a0=G(g0,vec2(0)),a1=G(g1,vec2(0)); float e=0.; const int N=16; for(int i=0;i<N;i++){ float a=6.2832*float(i)/float(N); vec2 d=vec2(cos(a),sin(a))*w; vec4 b0=G(g0,d),b1=G(g1,d);
  bool fa=a1.x>0.&&a1.x<6.5||a1.x>8.5,fb=b1.x>0.&&b1.x<6.5||b1.x>8.5; bool hit=false;
  if(fa!=fb) hit=true; else if(fa&&fb){ float dz=abs(a0.w-b0.w); if(dz>.05) hit=true; else if(a1.y!=b1.y&&(dz>.022||dot(a0.xyz,b0.xyz)<.35)) hit=true; else if(ks>.5&&a1.x!=b1.x) hit=true; }
  e+=hit?1.:0.; } return smoothstep(.10,.34,e/float(N)); }
// Ink line around a shoulder blade drawn on the back.
float bladeLine(float w){ float lo=1.,hi=0.; for(int i=0;i<12;i++){ float a=6.2832*float(i)/12.; float v=G(g2,vec2(cos(a),sin(a))*w).y; lo=min(lo,v); hi=max(hi,v); } return smoothstep(.2,.8,hi-lo); }
void main(){ vec4 a=G(g0,vec2(0)),b=G(g1,vec2(0)),c=G(g2,vec2(0)); vec3 n=a.xyz; int m=int(b.x+.5); bool fg=m>0&&m<7||m>8; vec3 base=pal[m==0?8:m]; vec3 V=-cf; float nl=dot(n,sun); float al=1.; vec3 col;
  float fres=pow(1.-clamp(dot(n,V),0.,1.),2.5);
  if(style==0){ // soft matte 3D
    if(fg){ base=mix(mix(base,pal[12],c.x*.88),vec3(1.,.96,.84),c.y); float d=clamp(nl*.72+.28,0.,1.)*mix(.35,1.,b.z); vec3 sky=mix(vec3(.80,.74,.62),vec3(.98,1.,1.04),n.y*.5+.5); col=base*(d*.82*vec3(1.06,1.0,.92)+.40*sky*b.w)+fres*.16*b.w; float sp=pow(clamp(dot(reflect(-sun,n),V),0.,1.),24.); col+=sp*.07*b.z; col=mix(col,vec3(.12,.12,.09),c.z*.9); col*=.95*mix(.80,1.,b.w);} 
    else col=base*mix(.74,1.,b.z)*mix(.70,1.,b.w); }
  else if(style==1){ // sticker: flat two-tone and ink outline
    if(fg){ base=mix(mix(base,pal[12],step(.35,c.x)*.92),vec3(1.,.98,.90),c.y); float s=step(.16,nl)*step(.45,b.z); s=max(s,0.); col=mix(base*vec3(.80,.80,.72),base,s); if(m==9) col=mix(base,base*2.1,smoothstep(.93,.95,dot(n,normalize(sun+V)))); col=mix(col,pal[0],max(c.z,bladeLine(lw*.6))); }
    else col=mix(base*.88,base,step(.28,b.z));
    float e=edge(lw,0.); float e2=edge(lw*.55,1.); float k=max(e,e2); col=mix(col,pal[0],k); if(k>.01) fg=true; if(layer==1) al=(m>0&&m<7||m>8)?1.:k; }
  else if(style==2){ // ink line drawing with one accent
    if(fg){ col=mix(pal[13],pal[12],smoothstep(.0,.6,c.x)*.95); if(m==6) col=pal[0]; if(m==3) col=pal[14]; if(m==4) col=pal[0]*1.0+.0; if(m==5) col=pal[13]; col=mix(col,pal[0],c.z); float s=step(nl,.02); vec2 q=gl_FragCoord.xy; float h=smoothstep(.62,.80,abs(fract((q.x+q.y)/(lw*4.2))*2.-1.)); if(m!=6&&m!=4) col=mix(col,pal[0],s*h*.55); col=mix(col,pal[13],c.y); col=mix(col,pal[0],bladeLine(lw*.7)); }
    else { col=pal[13]; vec2 q=gl_FragCoord.xy; float h=smoothstep(.62,.80,abs(fract((q.x-q.y*2.2)/(lw*6.))*2.-1.)); col=mix(col,pal[0],step(b.z,.45)*h*.42); }
    float k=max(edge(lw,0.),edge(lw*.5,1.)); col=mix(col,pal[0],k); al=(m>0&&m<7||m>8)?1.:k; }
  else { // see-through body, bones picked out
    if(fg){ float f=pow(1.-clamp(dot(n,V),0.,1.),1.6); vec3 k=normalize(cr*-.4+cu*.8+V*.5); col=pal[10]*(.20+.34*clamp(dot(n,k),0.,1.)*mix(.6,1.,b.w))+pal[11]*f*.62; if(m==3||m==6||m==4||m==5) col*=.72; col=mix(col,pal[12]*(.55+.45*clamp(dot(n,k),0.,1.)),c.x*.75*(1.-c.y)); col=mix(col,pal[13]*.82,c.w*.8); col=mix(col,pal[13]*(.72+.34*clamp(dot(n,k),0.,1.)),c.y); }
    else { vec2 q=(gl_FragCoord.xy/res-.5); col=pal[8]*(1.12-.9*dot(q,q)); if(m==7) col*=1.16; col*=mix(.62,1.,b.w)*mix(.86,1.,b.z); }
    if(fg){ float e=edge(lw*.5,0.); col=mix(col,pal[11]*1.05,e*.6);} }
  if(layer==0||style==0||style==3) al=1.; o=vec4(clamp(col,0.,1.)*al,al); }`;

// ---- renderer ---------------------------------------------------------------
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const BASE = ["#26301a", "#c98b62", "#a5d238", "#3d4a5c", "#fbf7ea", "#ee7b3d", "#40291c", "#e9dfc3", "#faf6ea", "#2b3038", "#8fa6a0", "#d5ece2", "#ff7a3d", "#ffffff", "#e9e6db", "#ffffff"];
const STYLES = {
  // The app's figures. White floor: the app multiplies the picture onto its own background.
  app: { id: 1, pal: { 1: "#e0a578", 2: "#9ccb2e", 3: "#4b6a8f", 4: "#fffdf4", 5: "#f0b13e", 7: "#e3f3b8", 8: "#ffffff", 9: "#3a4333", 10: "#f0b13e", 11: "#e2d3ab", 15: "#f1ead6", 12: "#ff7a33" } },
  soft: { id: 0, pal: { 0: "#26301a", 1: "#d29a70", 2: "#8dba2c", 3: "#34503f", 4: "#fdfaf0", 5: "#9ccb2e", 6: "#4a2f20", 7: "#cfe3c2", 8: "#f6f0df", 12: "#ff6a2b" } },
  sticker: { id: 1, pal: { 1: "#e0a578", 2: "#9ccb2e", 3: "#4b6a8f", 4: "#fffdf4", 5: "#f0b13e", 7: "#d9ef9e", 8: "#faf6ea", 9: "#3a4333", 12: "#ff7a33" } },
  ink: { id: 2, pal: { 0: "#1c2114", 12: "#ff8a3c", 13: "#ffffff", 14: "#e4e2d8" } },
  xray: { id: 3, pal: { 7: "#24402f", 8: "#1c3226", 10: "#9fc4b4", 11: "#bfe8d6", 12: "#ff8a3c", 13: "#fff6da" } },
};
const cv = document.getElementById("gl"), out = document.getElementById("out"), cx = out.getContext("2d");
const gl = cv.getContext("webgl2", { preserveDrawingBuffer: true, premultipliedAlpha: true, alpha: true, antialias: false }); gl.getExtension("EXT_color_buffer_float");
function prog(fs) { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(h)); gl.attachShader(p, h); } gl.bindAttribLocation(p, 0, "a"); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); return p; }
const pg = prog(GEO), ps = prog(STY), U = (p) => (n) => gl.getUniformLocation(p, n);
gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
let W = 0, Hh = 0, fb, tex;
function size(w, h) { if (w === W && h === Hh) return; W = w; Hh = h; for (const c of [cv, out]) { c.width = w; c.height = h; } fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); tex = [0, 1, 2].map((i) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, w, h); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0); return t; }); gl.drawBuffers([0, 1, 2].map((i) => gl.COLOR_ATTACHMENT0 + i)); }

/** Point the camera so the whole movement fills the picture. `cam.fit` scales the result (1 = snug). */
function autofit(E) {
  if (E.fitted) return; E.fitted = true;
  const c = (E.cam = { az: -25, el: 12, dist: 6, sun: [-0.35, 1.7, 0.45], fit: 1, ...E.cam }), a = (c.az * Math.PI) / 180, e = (c.el * Math.PI) / 180, dir = [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)], cr = V.norm(V.cross(V.mul(dir, -1), [0, 1, 0])), cu = V.cross(cr, V.mul(dir, -1));
  let x0 = 9, x1 = -9, y0 = 9, y1 = -9; const J0 = solve(E.frame(0)); const add = (p, m) => { const x = V.dot(p, cr), y = V.dot(p, cu); x0 = Math.min(x0, x - m); x1 = Math.max(x1, x + m); y0 = Math.min(y0, y - m); y1 = Math.max(y1, y + m); };
  for (let i = 0; i < 16; i++) { const J = solve(E.frame(i / 16)); add(J.head, 0.14); add(V.at(J.head, [J.he.u, 0.1], [J.he.f, -0.08]), 0.07); for (const k of ["L", "R"]) { for (const j of ["sh", "el", "kn"]) add(J[j + k], 0.06); add(V.at(J["wr" + k], [J["hd" + k], 0.13]), 0.05); add(J["an" + k], 0.08); add(V.at(J["an" + k], [J["td" + k], 0.13]), 0.06); } add(J.P, 0.14);
    if (E.fitProps && E.props) for (const q of E.props(J, J0, i / 16)) { if (q.a) { add(q.a, q.r); add(q.b, q.r); } else for (const s of [-1, 1]) add(V.at(q.c, [q.h, s]), 0); } }
  if (c.focus) { const f = c.focus(J0), r = c.radius || 0.3; x0 = V.dot(f, cr) - r * 1.25; x1 = x0 + r * 2.5; y0 = V.dot(f, cu) - r; y1 = y0 + 2 * r; }
  c.zoom = Math.min(0.87 / (y1 - y0), 1.17 / (x1 - x0), c.focus ? 9 : 0.8) * c.dist * c.fit; c.at = V.at([0, 0, 0], [cr, (x0 + x1) / 2], [cu, (y0 + y1) / 2]);
}

/** Paint one frame of `ex` in `styleName` at phase t (0-1) on #out. */
function draw(ex, styleName, t, w, h) {
  size(w, h); if (EXERCISES[ex].cam?.fit !== undefined || !EXERCISES[ex].cam?.at) autofit(EXERCISES[ex]); const E = EXERCISES[ex], S = STYLES[styleName], f = E.frame(t), J = solve(f), c = { ...E.cam, ...(f.cam || {}) };
  const a = (c.az * Math.PI) / 180, e = (c.el * Math.PI) / 180, dir = [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)];
  const ro = V.at(c.at, [dir, c.dist]), cf = V.mul(dir, -1), cr = V.norm(V.cross(cf, [0, 1, 0])), cu = V.cross(cr, cf), zoom = c.zoom;
  const project = (p) => { const d = V.sub(p, ro), z = V.dot(d, cf); return [w / 2 + ((V.dot(d, cr) * zoom) / z) * h, h / 2 - ((V.dot(d, cu) * zoom) / z) * h]; };
  const sun = V.norm(V.at([0, 0, 0], [cr, c.sun?.[0] ?? -0.55], [[0, 1, 0], c.sun?.[1] ?? 1.05], [dir, c.sun?.[2] ?? 0.55]));
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, w, h); gl.useProgram(pg); const u = U(pg), v3 = (n, v) => gl.uniform3fv(u(n), v), f1 = (n, v) => gl.uniform1f(u(n), v), pair = (n, k) => gl.uniform3fv(u(n), [...J[k + "L"], ...J[k + "R"]]);
  gl.uniform2f(u("res"), w, h); v3("ro", ro); v3("cr", cr); v3("cu", cu); v3("cf", cf); f1("zoom", zoom); v3("sun", sun);
  v3("P", J.P); v3("pu", J.pe.u); v3("pl", J.pe.l); v3("pf", J.pe.f); v3("C", J.rib); v3("cU", J.ch.u); v3("cL", J.ch.l); v3("cF", J.ch.f); v3("H", J.head); v3("hU", J.he.u); v3("hL", J.he.l); v3("hF", J.he.f); v3("waist", J.waist); v3("neck", J.neck);
  for (const [n, k] of [["sh", "sh"], ["el", "el"], ["wr", "wr"], ["hd", "hd"], ["hn", "hn"], ["hip", "hip"], ["kn", "kn"], ["an", "an"], ["td", "td"], ["fu", "fu"]]) pair(n, k);
  f1("bellOn", f.bell ? 1 : 0); v3("bell", f.bell?.pos || [0, 0, 0]); v3("bellUp", f.bell?.up || [0, 1, 0]); f1("bare", S.id === 3 || f.bare ? 1 : 0); f1("scapOn", f.scap ? 1 : 0); f1("scap", f.scap || 0.08);
  f1("matOn", E.mat ? 1 : 0); gl.uniform4fv(u("matBox"), E.mat || [0, 0, 1, 1]);
  const hl = (E.muscles ? E.muscles(t, J, styleName) : []).concat(Array(8).fill([[0, 0, 0], [0, 0, 0], 0, 0])).slice(0, 8);
  gl.uniform4fv(u("hlA"), hl.flatMap((m) => [...m[0], m[2]])); gl.uniform4fv(u("hlB"), hl.flatMap((m) => [...m[1], m[3]]));
  const pts = [J.P, J.waist, J.neck, J.head, ...["sh", "el", "wr", "hip", "kn", "an"].flatMap((k) => [J[k + "L"], J[k + "R"]]), ...["L", "R"].flatMap((k) => [V.at(J["wr" + k], [J["hd" + k], 0.17]), V.at(J["an" + k], [J["td" + k], 0.19])]), ...(f.bell ? [f.bell.pos] : [])];
  const props = E.props ? E.props(J, E.J0 || (E.J0 = solve(E.frame(0))), t) : [], caps = props.filter((q) => q.a), boxes = props.filter((q) => q.c);
  if (caps.length > 28 || boxes.length > 6) throw new Error("too many props: " + ex);
  for (const q of caps) pts.push(q.a, q.b); for (const q of boxes) for (const i of [-1, 1]) for (const j of [-1, 1]) for (const k of [-1, 1]) pts.push([q.c[0] + i * q.h[0], q.c[1] + j * q.h[1], q.c[2] + k * q.h[2]]);
  const pad = (a, n, z) => a.concat(Array(n).fill(z)).slice(0, n).flat();
  gl.uniform1i(u("nC"), caps.length); gl.uniform1i(u("nB"), boxes.length);
  gl.uniform4fv(u("cA"), pad(caps.map((q) => [...q.a, q.r]), 28, [0, 0, 0, 0])); gl.uniform4fv(u("cB"), pad(caps.map((q) => [...q.b, q.r2 ?? q.r]), 28, [0, 0, 0, 0])); gl.uniform2fv(u("cM"), pad(caps.map((q) => [q.m, 20 + (q.g || 0)]), 28, [0, 0]));
  gl.uniform4fv(u("bC"), pad(boxes.map((q) => [...q.c, q.m]), 6, [0, 0, 0, 0])); gl.uniform4fv(u("bH"), pad(boxes.map((q) => [...q.h, 0]), 6, [0, 0, 0, 0]));
  const mid = [0, 1, 2].map((i) => (Math.min(...pts.map((p) => p[i])) + Math.max(...pts.map((p) => p[i]))) / 2); gl.uniform4f(u("ball"), ...mid, Math.max(...pts.map((p) => V.len(V.sub(p, mid)))) + 0.24);
  const box = (ps, m) => [0, 1].map((i) => Math.min(...ps.map((p) => p[i])) - m).concat([0, 1].map((i) => Math.max(...ps.map((p) => p[i])) + m));
  gl.uniform4fv(u("boxS"), box(pts.map((p) => { const [x, y] = project(p); return [(x - w / 2) / h, (h / 2 - y) / h]; }), (0.17 * zoom) / c.dist)); gl.uniform4fv(u("boxF"), box(pts.map((p) => [p[0] - (sun[0] * p[1]) / sun[1], p[2] - (sun[2] * p[1]) / sun[1]]), 0.3));
  gl.disable(gl.BLEND); gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.useProgram(ps); const s = U(ps); ["g0", "g1", "g2"].forEach((n, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, tex[i]); gl.uniform1i(s(n), i); });
  const pal = BASE.map((b, i) => S.pal[i] || b); gl.uniform3fv(s("pal"), pal.flatMap(hex)); gl.uniform2f(s("res"), w, h); gl.uniform1i(s("style"), S.id); gl.uniform1f(s("lw"), h * 0.0052); for (const [n, v] of [["sun", sun], ["cr", cr], ["cu", cu], ["cf", cf]]) gl.uniform3fv(s(n), v);
  const paint = (layer) => { gl.uniform1i(s("layer"), layer); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.drawArrays(gl.TRIANGLES, 0, 3); cx.drawImage(cv, 0, 0); };
  cx.clearRect(0, 0, w, h); const ctx = { cx, project, w, h, J, f, pal, style: styleName, solveAt: (q) => { const g = E.frame(((q % 1) + 1) % 1); return { f: g, J: solve(g) }; } };
  if (S.id === 1 || S.id === 2) { paint(0); if (E.under) { // hide the figure from the floor layer, draw effects, put it back on top
      E.under(t, ctx); } paint(1); } else paint(0);
  if (E.over) E.over(t, ctx);
}
