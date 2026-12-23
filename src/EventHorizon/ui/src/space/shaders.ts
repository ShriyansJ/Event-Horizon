/* The shaders, in WebGL 2's language. This is the look the design settled on: change a number here and the black hole changes.
   The hole is a real one: every pixel follows its light path around the mass, and the disc is seen wherever that path crosses it. */

export const VS = `#version 300 es
in vec2 p;void main(){gl_Position=vec4(p,0.,1.);}`;
const NOISE = `float h(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.x+p.y)*p.z);}
float n3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z);}
`;
// the same noise read from a small table (64 cells a side, four corners to a texel). Working it out in place made the surfaces take
// the driver many seconds to build the first time the app ran
const TABLE = `precision highp int;uniform highp sampler2D lat;
vec4 cell(ivec3 c){c&=63;return texelFetch(lat,ivec2(c.x+((c.z&7)<<6),c.y+((c.z>>3)<<6)),0);}
float h(vec3 p){return cell(ivec3(floor(p))).x;}
float n3(vec3 p){vec3 i=floor(p),f=p-i;f=f*f*(3.-2.*f);ivec3 c=ivec3(i);vec4 a=mix(cell(c),cell(c+ivec3(0,0,1)),f.z);vec2 k=mix(a.xz,a.yw,f.x);return mix(k.x,k.y,f.y);}
`;
export const LAT = `#version 300 es
precision highp float;out vec4 o;${NOISE.split('\n')[0]}
float w(ivec3 c){c&=63;return h(vec3(c)-64.*step(48.,vec3(c)));} // wraps without a seam
void main(){ivec2 q=ivec2(gl_FragCoord.xy);ivec3 c=ivec3(q.x&63,q.y&63,(q.x>>6)+((q.y>>6)<<3));o=vec4(w(c),w(c+ivec3(1,0,0)),w(c+ivec3(0,1,0)),w(c+ivec3(1,1,0)));}`;
// the gas, drawn once into a map (across: angle, up: radius) far finer than the screen, then only looked up
export const GAS = `#version 300 es
precision highp float;uniform vec2 R;out vec4 o;
float h(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.x+p.y)*p.z);}
float n3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);
 return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z);}
float rdg(float x){return 1.-abs(2.*x-1.);}
float gas(float r,float a){ // long filaments sheared around the hole, wandering a little so they never look like record grooves
 a+=1.9*log(r);vec2 c=vec2(cos(a),sin(a));
 r+=(n3(vec3(c*2.2,r*1.3+20.))-.5)*.30+(n3(vec3(c*6.,r*3.1+40.))-.5)*.09;a+=(n3(vec3(c*1.7+4.,r*1.1))-.5)*.5;c=vec2(cos(a),sin(a));
 float d=n3(vec3(c*1.5,r*1.9))*.33+rdg(n3(vec3(c*2.4+7.,r*4.6)))*.25+rdg(n3(vec3(c*4.6+3.,r*11.)))*.19+n3(vec3(c*9.,r*25.))*.12+rdg(n3(vec3(c*15.,r*54.)))*.07+n3(vec3(c*27.,r*110.))*.04;
 return smoothstep(.27,.80,d);}
void main(){vec2 u=gl_FragCoord.xy/R;float a=u.x*6.2831853,r=mix(2.45,8.35,u.y);o=vec4(gas(r,a),gas(r+11.,a),0.,1.);}`;
export const HOLE = (n: number) => `#version 300 es
precision highp float;precision highp sampler2D;
uniform vec2 R,shift;uniform vec3 cam,X,Y,Z,N,A;uniform vec4 hot;uniform vec2 ign;uniform float F,T,boost,px,ring;uniform sampler2D gas;out vec4 o;
uniform vec3 tr,tg,tb;vec3 tone(vec3 c){return vec3(dot(c,tr),dot(c,tg),dot(c,tb));}
const float RI=2.75,RO=7.4,G0=2.45,G1=8.35,PI=3.14159265,TAU=6.2831853;const int NS=${n};
const vec2 OFF[4]=vec2[4](vec2(-.125,-.375),vec2(.375,-.125),vec2(-.375,.125),vec2(.125,.375));
// a light path seen from the side: with u=1/r and the horizon at r=1, u bends as u''=1.5u*u-u
float bend(float u){return(1.5*u-1.)*u;}
void go(inout vec2 s,float h){float a=bend(s.x),b=bend(s.x+h*.5*s.y+h*h*.125*a),c=bend(s.x+h*s.y+h*h*.5*b);s+=h*vec2(s.y+h*(a+2.*b)/6.,(a+4.*b+c)/6.);}
vec3 heatc(float t){vec3 c=mix(vec3(.34,.075,.012),vec3(.90,.33,.075),smoothstep(.02,.24,t));c=mix(c,vec3(1.,.55,.19),smoothstep(.20,.50,t));c=mix(c,vec3(1.,.80,.52),smoothstep(.48,.98,t));return mix(c,vec3(1.,.96,.90),smoothstep(.85,1.45,t));}
// d*: how r and the angle change from one pixel to the next, so the map is filtered exactly as much as it is squeezed
float strand(float r,float a,float w,float s,vec2 dr,vec2 da,int ch){float dw=-1.5*w/r;vec2 k=vec2(1./TAU,1./(G1-G0));
 vec4 g=textureGrad(gas,vec2(a-w*s,r-G0)*k,vec2(da.x-dw*s*dr.x,dr.x)*k,vec2(da.y-dw*s*dr.y,dr.y)*k);return ch==0?g.r:g.g;}
vec4 disc(float r,vec3 q,vec3 v,float a,vec2 dr,vec2 da){
 if(r<RI*.9||r>RO+.8)return vec4(0);
 float w=2.1*pow(r,-1.5),P=30.,f0=fract(T/P),f1=fract(T/P+.5),k=abs(2.*f0-1.);
 float m=textureLod(gas,vec2(.5),16.).r,d=mix(strand(r,a,w,(f0-.5)*P,dr,da,0),strand(r,a,w,(f1-.5)*P,dr,da,1),k);
 d=clamp(m+(d-m)/sqrt(k*k+(1.-k)*(1.-k)),0.,1.); // two drifting copies cross-fade; give back the contrast that costs
 float fw=length(dr),edge=smoothstep(RI*.93-fw*.6,RI*1.10+fw*.4,r)*(1.-smoothstep(RO*.46,RO,r+(d-.5)*2.2));
 float be=min(.62,sqrt(.5/(r-1.)));
 float D=sqrt(1.-be*be)/(1.+be*dot(cross(N,q),v))*sqrt(1.-1./r)*1.22;
 float heat=pow(RI/r,1.45)*(.24+1.05*d);
 if(hot.z>.004){float x=mod(a-hot.x+PI,TAU)-PI;x*=r/(hot.w*(x>0.?.5:2.1));float y=(r-hot.y)/(hot.w*.55);heat+=hot.z*exp(-x*x-y*y)*(.35+.95*d);edge=max(edge,min(1.,hot.z*exp(-x*x-y*y))*step(RI*.92,r));}
 if(ign.x<50.){edge*=1.-smoothstep(ign.x-1.5,ign.x,r);float y=(r-ign.x+.8)/.55;heat*=1.+1.5*exp(-y*y);}
 float t=clamp(heat*pow(D,1.3),0.,1.6),I=(2.35*pow(heat,1.55)+.035)*pow(D,2.0);
 return vec4(heatc(t)*I*boost,clamp(edge*(.16+1.25*d),0.,.97));}
vec3 haze(float r,vec3 v){return r<RI*.9?vec3(0):vec3(1.,.42,.13)*(1.-smoothstep(RI,min(RO+.6,max(ign.x,RI+.2)),r))*smoothstep(RI-.2,RI+1.4,ign.x)*.588/max(abs(dot(v,N)),.12)*.012*boost;}
void main(){
 vec3 ph=normalize(cam),B=cross(N,A),sd_=normalize(cross(N,Z)),sum=vec3(0);float u0=1./length(cam),hN=dot(ph,N),ws=0.,al=0.;
 if(ring>0.){vec2 q=(gl_FragCoord.xy*2.-R)/R.y-shift;vec3 v=normalize(F*Z+q.x*X+q.y*Y);float cd=dot(v,ph),w2=u0*u0*cd*cd/max(1.-cd*cd,1e-9),b=inversesqrt(w2+u0*u0-u0*u0*u0);if(cd>0.||b<2.5||b>3.05)discard;}
 for(int i=0;i<NS;i++){
  vec2 q=((gl_FragCoord.xy+(NS>1?OFF[i]:vec2(0)))*2.-R)/R.y-shift;vec3 v=normalize(F*Z+q.x*X+q.y*Y);
  // the path stays in the plane of the eye, the hole and the pixel, and meets the disc at angle f, then again half a turn on
  float cd=dot(v,ph);vec3 e=v-cd*ph;float sd=max(length(e),1e-5);e/=sd;float f=atan(-hN,dot(e,N));if(f<0.)f+=PI;
  vec2 s=vec2(u0,-u0*cd/sd),s1,s2;float b=inversesqrt(s.y*s.y+u0*u0-u0*u0*u0);int st=0;
  // b is how far the path aims from the hole. Past 4.65 it can cross the disc only once, and a strict upper bound on u tells when it misses altogether
  bool wide=b>4.65;float m=(1.+.7/b)/b;int n=wide?7:12;
  if(wide&&u0*cos(f)+s.y*sin(f)+1.5*(1.-cos(f))*m*m<1./8.3)st=2;
  else for(int k=0;k<n;k++){go(s,f/float(n));if(s.x>1.){st=1;break;}if(s.x<0.){st=2;break;}}
  s1=st==0?s:vec2(st==1?1.:.02,0.);
  if(st==0&&!wide)for(int k=0;k<14;k++){go(s,PI/14.);if(s.x>1.){st=1;break;}if(s.x<0.){st=2;break;}}
  s2=st==0&&!wide?s:vec2(st==1?1.:.02,0.);
  vec3 r1=cos(f)*ph+sin(f)*e,t1=cos(f)*e-sin(f)*ph;float ra=1./s1.x,rb=1./s2.x,ca=dot(r1,A),sa=dot(r1,B),a=atan(sa,ca);
  vec2 da=ca*vec2(dFdx(sa),dFdy(sa))-sa*vec2(dFdx(ca),dFdy(ca)),dr1=vec2(dFdx(ra),dFdy(ra)),dr2=vec2(dFdx(rb),dFdy(rb));float gs=NS>1?.55:.85;da*=gs;dr1*=gs;dr2*=gs;
  vec3 v1=normalize(t1-s1.y/s1.x*r1),v2=normalize(s2.y/s2.x*r1-t1),c=vec3(0);float tr=1.;
  c+=haze(ra,v1);vec4 g=disc(ra,r1,v1,a,dr1,da);c+=g.rgb*g.a;tr*=1.-g.a;
  c+=tr*haze(rb,v2);g=disc(rb,-r1,v2,a+PI,dr2,da);c+=tr*g.rgb*g.a;tr*=1.-g.a;
  if(cd<0.){ // light that circles the hole more than once: a ring about a pixel wide, so it is drawn from its exact place
   float x=exp(-f),w=length(vec2(.009*x,px*(NS>1?.58:.75))),k=dot(e,sd_);c+=tr*exp(-pow((b-2.5981-.036*x)/w,2.))*(.6+.4*x)*mix(vec3(1.,.50,.18),vec3(1.,.86,.68),.5+.5*k)*(.42+.40*k)*1.25*boost*ign.y;}
  // alpha: how much sky shows. It goes negative over the shadow, where no glow may leak in
  float mask=cd<0.?1.-smoothstep(2.61,3.4,b):0.,k=1./(1.+max(c.r,c.g));sum+=c*k;ws+=k;al+=tr*(1.-2.*mask);}
 o=vec4(tone(sum/ws),al/float(NS));}`;
export const DOWN = `#version 300 es
precision highp float;uniform sampler2D t;uniform vec2 R,px;uniform float cut;out vec4 o;
vec3 g(vec2 u){return min(max(texture(t,u).rgb-cut,0.),vec3(5.));}
void main(){vec2 u=gl_FragCoord.xy/R;o=vec4((g(u+px)+g(u-px)+g(u+vec2(px.x,-px.y))+g(u+vec2(-px.x,px.y)))*.25,1.);}`;
export const BLUR = `#version 300 es
precision highp float;uniform sampler2D t;uniform vec2 d;uniform vec2 R;uniform float cut;out vec4 o;
void main(){vec2 u=gl_FragCoord.xy/R;vec3 s=vec3(0);float w=0.;
for(int i=-7;i<=7;i++){float k=exp(-float(i*i)/20.);vec3 c=texture(t,u+d*float(i)).rgb;c=max(c-cut,0.);s+=min(c,vec3(5.))*k;w+=k;}o=vec4(s/w,1);}`;
export const COMP = `#version 300 es
precision highp float;uniform sampler2D t,b1,b2;uniform vec2 R;uniform vec3 glow;uniform float dim;out vec4 o;
float h(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.x+p.y)*p.z);}
void main(){vec2 u=gl_FragCoord.xy/R;vec4 s=texelFetch(t,ivec2(gl_FragCoord.xy),0);
 vec3 c=s.rgb+(texture(b1,u).rgb*.15+texture(b2,u).rgb*.17)*glow*(1.-.97*clamp(-s.a,0.,1.));
 c*=1.12*dim;float x=max(c.r,max(c.g,c.b));c=mix(c*(1.+c/60.)/(1.+c),c*(1.+x/60.)/(1.+x),.55);c=pow(min(c,1.),vec3(.86));c=mix(c,c*c*(3.-2.*c),.34);c=max(mix(vec3(dot(c,vec3(.3,.59,.11))),c,1.22),0.);
 float l=max(c.r,max(c.g,c.b));c+=(h(vec3(gl_FragCoord.xy,1.))-.5)/200.*smoothstep(0.,.03,l);o=vec4(c,1);}`;
export const SV = `#version 300 es
in vec4 p;uniform vec3 X,Y,Z;uniform vec2 hc,shift,R;uniform float F,hz,sh,dp;out vec3 c;
void main(){float z=dot(p.xyz,Z);vec2 u=F*vec2(dot(p.xyz,X),dot(p.xyz,Y))/max(z,.05),d=u-hc;float b=max(length(d),1e-4),t=.5*(b+sqrt(b*b+8./hz*F*F));u=hc+d/b*t;
 float v=p.w*smoothstep(sh*1.05,sh*1.7,t);gl_Position=z<.05?vec4(9.,9.,0.,1.):vec4((u+shift)*vec2(R.y/R.x,1.),0.,1.);gl_PointSize=(2.2+2.6*v)*dp;
 c=v*mix(vec3(1.,.87,.74),vec3(.80,.89,1.),fract(p.w*91.7));}`;
export const SF = `#version 300 es
precision highp float;in vec3 c;uniform sampler2D t;uniform vec2 R;uniform float dim;out vec4 o;
void main(){vec2 q=gl_PointCoord*2.-1.;float r=dot(q,q);o=vec4(c*exp(-r*3.6)*dim*max(texelFetch(t,ivec2(gl_FragCoord.xy),0).a,0.),0.);}`;
export const PV = `#version 300 es
in vec2 p;uniform vec2 ctr,res;uniform float ext;void main(){gl_Position=vec4((ctr+p*ext)/res*2.-1.,0.,1.);}`;
/* a world's surface. skin() gives the mix of its two colours (x) and its relief (y).
   v: how busy the pattern is, how far it is stirred, the lean of the axis, the latitude of its storm */
const SKIN = `${TABLE}uniform vec4 v;uniform float rad,kind,seed;
float lod(float f){return clamp(1.6-f*3.2/rad,0.,1.);} // drop detail finer than a pixel
float fb(vec3 p){float a=lod(4.3),b=lod(9.1);return n3(p)*.5+n3(p*2.1+3.)*.27+mix(.5,a>0.?n3(p*4.3+7.):.5,a)*.15+mix(.5,b>0.?n3(p*9.1):.5,b)*.08;}
float bowls(vec3 p){vec3 c=floor(p-.5);float s=0.;for(int k=0;k<8;k++){vec3 i=c+vec3(k&1,(k>>1)&1,(k>>2)&1);vec4 r=cell(ivec3(i)+3);if(r.x<.38)continue;
  float x=length(p-i-.5-.5*(vec3(r.z,r.w,fract(r.x*13.7+r.y*5.3))-.5))/(.16+.34*r.y);if(x<1.5)s+=(x<1.?-(1.-x*x)*.85:0.)+.55*exp(-pow((x-1.02)/.17,2.));}return s;}
vec2 skin(vec3 p){
 if(kind<.5){float lo=seed*1.7,cl=cos(v.w);vec3 c=vec3(cl*cos(lo),sin(v.w),cl*sin(lo)),e=(p-c)*vec3(1.,1.8,1.);float s=smoothstep(.62,.0,length(e)),w=fb(p*2.2+seed); // games: a giant with belts and one great storm
  vec3 q=p+cross(c,p-c)*s*s*2.6;float t=fb(vec3(q.x*.8,q.y*v.x+w*v.y,q.z*.8)+seed)+.13*sin(q.y*v.x*1.7+w*2.6+seed);return vec2(mix(t,.93-.25*length(e),smoothstep(.55,.95,s)*.85),.5);}
 if(kind<1.5){float w=fb(p*1.6+seed),a=sin(p.y*v.x+w*v.y*2.2),b=sin(p.y*v.x*2.8+w*3.),s=fb(vec3(p.x*1.1,p.y*v.x*2.6+w*v.y*4.,p.z*1.1)+seed)-.5;return vec2(.53+.15*a/sqrt(.10+a*a)*(.55+.9*w)+.05*b/sqrt(.12+b*b)*lod(9.)+s*.62*lod(11.),.5);}                                          // videos: fine even bands
 if(kind<2.5){float lo=atan(p.z,p.x)/6.2832,la=asin(clamp(p.y,-1.,1.))/3.1416+.5,c=rad<26.?8.:floor(v.x)*4.;vec2 g=vec2(lo*c,la*c*.5),i=floor(g);g=abs(fract(g)-.5);float w=max(.035,c*.12/rad);
  float e=smoothstep(.5,.5-w*2.,max(g.x,g.y));return vec2(mix(.16,.42+.42*h(vec3(i,seed)),e),e);}                                                                           // applications: machined panels
 if(kind<3.5){float w=fb(p*1.9+seed),t=fb(p*v.x+w*v.y);return vec2(t+(t-.5)*.35,t);}                                                                                        // images: marbled swirls
 if(kind<4.5){float b=bowls(p*v.x+seed)+(rad>20.?bowls(p*v.x*2.3+seed+9.)*.5*lod(5.):0.),t=fb(p*3.4+seed);return vec2(t+b*.20,t*.35+b*.5);}                                  // archives: cratered rock
 if(kind<5.5){float r=abs(n3(p*v.x+seed)-.5)*2.,s=abs(n3(p*v.x*2.+seed+4.)-.5)*2.,k=smoothstep(0.,.20,min(r,s*1.3+.04));return vec2(.22+.55*k+.14*fb(p*4.),k);}               // documents: cracked ice
 float m=smoothstep(.40,.60,n3(p*v.x*.7+seed)),t=fb(p*3.+seed);return vec2(t*.8+m*.30-.02,t+m*.35);}                                                                          // the rest: dusty plains
`;
export const PF = `#version 300 es
precision highp float;uniform vec2 ctr;uniform vec3 L,col,col2,rn,pull,key;uniform vec4 rv;uniform float op,ring,spin,lum,heat;out vec4 o;
${SKIN}vec3 turn(vec3 n){float ca=cos(v.z),sa=sin(v.z),cs=cos(spin),ss=sin(spin);vec3 p=vec3(ca*n.x+sa*n.y,-sa*n.x+ca*n.y,n.z);return vec3(cs*p.x+ss*p.z,p.y,-ss*p.x+cs*p.z);}
float band(float rr,float fp){if(rr<rv.x-.06||rr>rv.y+.06)return 0.;float w=rv.y-rv.x,t=(rr-rv.x)/w,
  b=mix(.5,n3(vec3(rr*13.,seed,0.)),clamp(1.6-fp*13.,0.,1.))*.6+mix(.5,n3(vec3(rr*39.,seed,3.)),clamp(1.6-fp*39.,0.,1.))*.4;b=(.10+.98*b)*smoothstep(-.05,.07,t)*(1.-smoothstep(.90,1.03,t))*rv.w;
  float g=max(.030,fp/w*.8);return b*(1.-.86*min(1.,.06/(g*2.))*(smoothstep(rv.z-g,rv.z+g,t)-smoothstep(rv.z+.075-g,rv.z+.075+g,t)));}
void main(){
 vec2 q=(gl_FragCoord.xy-ctr)/rad;if(pull.z>0.){vec2 d=pull.xy,e=vec2(-d.y,d.x);float a=dot(q,d),b=dot(q,e);a/=1.+pull.z*(a>0.?1.25:.75);b*=1.+pull.z*(.30+.30*max(a,0.));q=d*a+e*b;}
 float px=1.6/rad,r=length(q),sz=-9.,burn=1.;vec4 c=vec4(0);
 if(r<1.){vec3 n=vec3(q,sqrt(1.-r*r)),p=turn(n);sz=n.z;vec2 k=skin(p);
  if(kind>3.5||kind>2.5&&kind<3.5){float e=max(1.5/rad,.022),B=kind<3.5?.07:kind<4.5?.17:kind<5.5?.045:.12;vec2 g=vec2(skin(turn(normalize(n+vec3(e,0.,0.)))).y,skin(turn(normalize(n+vec3(0.,e,0.)))).y)-k.y;n=normalize(n-vec3(g*B/e,0.));}
  float t=smoothstep(.20,.80,k.x),d=dot(n,L)+(t-.5)*.06,lam=pow(clamp((d+.16)/1.16,0.,1.),1.3),fr=pow(1.-sz,2.6);
  if(ring>.5){float s=-dot(vec3(q,sz),rn)/(dot(L,rn)+1e-4);if(s>0.)lam*=1.-.72*min(1.,band(length(vec3(q,sz)+L*s),2./rad));} // the rings throw a shadow
  vec3 al=mix(pow(col2,vec3(1.45))*1.05,pow(col,vec3(1.45))*1.24,t);
  // key: the disc. fill: starlight from above and a little from the viewer, so no side is ever lost in the dark
  vec3 s=al*(key*lam*lum+vec3(.205,.222,.268)*(.72+.38*n.y)+vec3(.115,.108,.100)*sz)+key*vec3(.694,.564,.383)*fr*lam*.62*lum+vec3(.50,.60,.78)*fr*.15;
  if(kind>4.5&&kind<5.5)s+=vec3(1.,.9,.78)*pow(max(dot(reflect(-L,n),vec3(0.,0.,1.)),0.),26.)*.55*k.y;
  if(kind>1.5&&kind<2.5&&rad>15.){float cc=floor(v.x)*4.;vec2 g=vec2(atan(p.z,p.x)/6.2832*cc*2.,(asin(clamp(p.y,-1.,1.))/3.1416+.5)*cc);float w=h(vec3(floor(g),seed+5.));g=abs(fract(g)-.5);s+=vec3(1.,.66,.30)*step(.80,w)*smoothstep(.30,.16,max(g.x,g.y))*(1.-smoothstep(0.,.35,lam))*.75;} // lit windows on the night side
  if(heat>0.){float m=n3(p*3.2+seed)*.52+n3(p*8.1+seed)*.27+mix(.5,n3(p*19.+seed),lod(19.))*.21,e=heat*1.30-.22,g=smoothstep(e+.20,e,m)*smoothstep(0.,.10,heat);s+=vec3(1.05,.27,.05)*heat*heat*(.2+m)+vec3(1.9,.46,.07)*pow(g,1.6)+vec3(3.2,2.1,1.1)*pow(g,7.);burn=smoothstep(e-1.2/rad,e+1.2/rad+.012,m);}
  s=1.-exp(-s*1.25);c=vec4(s,1.)*(1.-smoothstep(1.-px,1.,r))*burn;}
 if((kind<1.5||kind>2.5&&kind<3.5||kind>4.5&&kind<5.5)&&r>1.-px&&r<1.2)c.rgb+=mix(col,vec3(1.),.35)*exp(-(r-1.)*rad*.42)*pow(max(dot(vec3(q/r,.25),L),0.),1.5)*.34*lum*(1.-c.a)*clamp(1.-heat*2.2,0.,1.); // a thin line of air
 if(ring>.5){float z=-(rn.x*q.x+rn.y*q.y)/rn.z;vec3 P=vec3(q,z);float rr=length(P);
  if(rr>rv.x-.06&&rr<rv.y+.06){float b=band(rr,1./(rad*max(rn.z,.12)))*clamp(1.-heat*1.5,0.,1.),pl=dot(P,L),shd=pl<0.?smoothstep(.90,1.06,length(P-L*pl)):1.,glow=.5+.5*dot(normalize(P),L);
   vec3 rc=mix(mix(col,col2,.25),vec3(.92,.82,.70),.42)*vec3(1.13,.96,.80)*(.10+shd*(.34+.52*glow)*lum);
   if(z>0.)c=c*(1.-b)+vec4(rc,1.)*b;else c+=vec4(rc,1.)*b*(1.-c.a);}}
 o=vec4(c.rgb*op,c.a*min(1.,op*1.6));}`;
// treemap: every tile is a flat piece of its world's surface, lit from where the hole stands
export const TF = `#version 300 es
precision highp float;uniform vec4 rect;uniform vec2 hole,R;uniform vec3 col,col2;uniform float k,dp;out vec4 o;
${SKIN}void main(){vec2 f=gl_FragCoord.xy-rect.xy,e=min(f,rect.zw-f),u=f/max(158.*dp,max(rect.z,rect.w)/1.62);float cr=3.*dp;vec2 cq=max(cr-e,0.);float a=clamp(cr-length(cq)+.5,0.,1.);
 vec3 p=vec3(u.x-.55,u.y-.72,.42);vec2 s=skin(p);vec2 l=hole-gl_FragCoord.xy;float dist=length(l)/R.y;l/=max(length(l),1.);
 float t=smoothstep(.20,.80,s.x),b=0.;if(kind>2.5){float q=.014;b=((s.y-skin(p+vec3(q*l.x,q*l.y,0.)).y)/q)*.10;}
 vec3 al=mix(pow(col2,vec3(1.45))*1.05,pow(col,vec3(1.45))*1.24,t);float lit=(.27+.72*exp(-dist*1.10))*(1.+clamp(b,-.6,.8));
 vec3 c=al*lit*vec3(1.12,1.,.88)*k;vec2 q=vec2(f.x,rect.w-f.y)/dp;c*=1.-.62*exp(-pow(q.x/190.,2.)-pow(q.y/64.,2.)); // calmer under the text
 float ed=1.-smoothstep(1.,1.6,min(e.x,e.y)/dp),fc=e.x<e.y?(f.x<rect.z*.5?-1.:1.)*l.x:(f.y<rect.w*.5?-1.:1.)*l.y;c+=al*ed*(.10+.55*max(fc,0.)*exp(-dist*.8));
 c=1.-exp(-c*1.2);o=vec4(c,1.)*a;}`;
export const MF = `#version 300 es
precision highp float;uniform sampler2D t;uniform float a;out vec4 o;void main(){o=texelFetch(t,ivec2(gl_FragCoord.xy),0)*a;}`;
// a soft dark patch behind text that sits on bright gas
export const KF = `#version 300 es
precision highp float;uniform vec4 rect;uniform float a,dp;out vec4 o;void main(){vec2 q=max(abs(gl_FragCoord.xy-rect.xy)-rect.zw,0.)/(15.*dp);o=vec4(vec3(1.-a*exp(-dot(q,q)*1.6)),1.);}`;
const PROJ = `uniform vec3 P,X,Y,Z;uniform vec2 hc,shift,R;uniform float F,hz,sh;
vec4 proj(vec3 p){vec3 d=p-P;float z=dot(d,Z),y=max(z,.5),back=y-hz,hid=0.;vec2 u=F*vec2(dot(d,X),dot(d,Y))/y;
 if(back>-4.){float dz=back>4.?back:(back+4.)*(back+4.)/16.;vec2 e=u-hc;float b=max(length(e),1e-4),t=.5*(b+sqrt(b*b+8.*dz/(hz*y)*F*F));u=hc+e/b*t;if(back>0.)hid=1.-smoothstep(sh,sh*1.04,t);}
 return vec4(u+shift,z,hid);}
`;
// an orbit: a ribbon one line wide, laid along the circle after the hole has bent it
export const LV = `#version 300 es
in vec2 p;uniform float r,wd,far;out vec4 v;
${PROJ}vec3 at(float a){return vec3(r*cos(a),0.,r*sin(a));}
void main(){float x=p.x*6.2831853,a=far+x-.97*sin(x);vec4 q=proj(at(a));vec2 t=(proj(at(a+.0008)).xy-proj(at(a-.0008)).xy)*R.y,m=length(t)>1e-6?normalize(vec2(-t.y,t.x)):vec2(0.,1.);
 float w=wd*.5+1.,z=min(q.z,min(dot(at(a-.02)-P,Z),dot(at(a+.02)-P,Z)));gl_Position=q.z<.5?vec4(9.,9.,0.,1.):vec4((q.xy*R.y+2.*w*p.y*m)/R,0.,1.);
 v=vec4(p.y*w,(1.-q.w)*smoothstep(.6,3.,z),(hz-q.z)/r,a);}`;
// it opens a gap wherever a name or a size sits on it (gap: centre, half width, strength)
export const LF = `#version 300 es
precision highp float;in vec4 v;uniform vec3 col;uniform vec2 al,cut;uniform float wd,gn,dp;uniform vec4 gap[44];out vec4 o;
void main(){if(mod(cut.x-v.w,6.2831853)>cut.y)discard;float k=clamp(wd*.5+.5-abs(v.x),0.,1.)*v.y*mix(al.y,al.x,smoothstep(-.45,.45,v.z));
 for(int i=0;i<int(gn);i++){vec4 g=gap[i];vec2 q=max(abs(gl_FragCoord.xy-g.xy)-vec2(g.z,8.*dp),0.)/dp;k*=1.-g.w*(1.-smoothstep(1.,9.,length(q)));}o=vec4(col*k,k);}`;
export const DV = `#version 300 es
in vec4 p;uniform float t,dp,op;out vec2 v;
${PROJ}void main(){float a=p.y-t*.0338*pow(8.6/p.x,1.5),s=floor(p.w)*.01;vec4 q=proj(vec3(p.x*cos(a),p.z,p.x*sin(a)));float d=min(1.7,s*28.8/max(q.z,.5))*dp*1.13;
 gl_Position=q.z<.5?vec4(9.,9.,0.,1.):vec4(q.xy*vec2(R.y/R.x,1.),0.,1.);gl_PointSize=d+2.;v=vec2(d*.5,fract(p.w)*op*(1.-q.w));}`;
export const DF = `#version 300 es
precision highp float;in vec2 v;uniform vec3 col;out vec4 o;void main(){float k=clamp(v.x+.5-length(gl_PointCoord-.5)*(v.x*2.+2.),0.,1.)*v.y;o=vec4(col*k,k);}`;
/* a file on its way in. pa: starting radius, starting angle, how tightly it winds, height. s runs from 0 (leaves its orbit) to 1 (crosses the horizon) */
const FALL = `uniform vec4 pa;uniform vec2 off;uniform float s,spread,op,dp;
vec3 path(float s){float u=clamp(1.-s,0.,1.),r=1.05+(pa.x-1.05)*pow(u,.6),a=pa.y-pa.z*(pow(u+.02,-.55)-.98917);return vec3(r*cos(a),pa.w*u,r*sin(a));}
vec4 go(float s){vec4 q=proj(path(s));q.xy+=off*pow(clamp(1.-s*1.6,0.,1.),2.);return q;}
uniform vec3 tr,tg,tb;vec3 tone(vec3 c){return vec3(dot(c,tr),dot(c,tg),dot(c,tb));}
vec3 ember(float r,float w){float t=smoothstep(7.2,2.6,r);return tone(mix(mix(vec3(.95,.27,.06),vec3(1.,.56,.20),smoothstep(0.,.55,t)),vec3(1.,.80,.50),smoothstep(.5,1.,t)*w));}
`;
export const RV = `#version 300 es
in vec2 p;uniform float wd;out vec4 v;
${PROJ}${FALL}void main(){float e=s+(p.x-.42)*spread,u=clamp(1.-e,0.,1.),r=1.05+(pa.x-1.05)*pow(u,.6);vec4 q=go(e);vec2 t=(go(e+.0015).xy-go(e-.0015).xy)*R.y,m=length(t)>1e-6?normalize(vec2(-t.y,t.x)):vec2(0.,1.);
 float w=wd*pow(max(sin(p.x*3.14159),0.),.75)*mix(.42,1.,smoothstep(1.6,7.,r))*.5+1.;gl_Position=q.z<.5?vec4(9.,9.,0.,1.):vec4((q.xy*R.y+2.*w*p.y*m)/R,0.,1.);
 v=vec4(p.y,p.x,r,(1.-q.w)*(e>=1.||e<=0.?0.:1.));}`;
export const RF = `#version 300 es
precision highp float;in vec4 v;uniform vec3 tint;uniform float op,seed,s;out vec4 o;
${NOISE}${FALL.slice(FALL.indexOf('uniform vec3 tr'))}void main(){float y=v.x,g=n3(vec3(y*5.,v.y*16.-s*9.,seed)),k=pow(max(1.-y*y,0.),1.6)*(.30+1.1*g*g+.75*exp(-y*y*26.));
 vec3 c=mix(tint*1.1,ember(v.z,1.),smoothstep(.12,.5,s))*k*sin(v.y*3.14159);float n=smoothstep(1.35,2.5,v.z);c*=mix(tone(vec3(1.,.22,.05)),vec3(1.),n)*(.10+.90*n)*1.35;c/=1.+1.05*max(c.r,max(c.g,c.b));o=vec4(c*op*v.w,0.);}`;
export const KV = `#version 300 es
in vec4 p;uniform float t,r0;uniform vec3 at,tint;uniform float mode;out vec4 c;out float w;
${PROJ}${FALL}void main(){vec4 q;float k;vec3 cl;
 if(mode<.5){float e=s+(p.x*1.25+.06)*spread,u=clamp(1.-e,0.,1.),r=1.05+(pa.x-1.05)*pow(u,.6);vec3 d=path(e);d+=(vec3(d.x,0.,d.z)/max(r,.5)*p.y+vec3(0.,p.z*.8,0.))*(.10+.32*spread)*smoothstep(1.,7.,r);q=proj(d);q.xy+=off*pow(clamp(1.-e*1.6,0.,1.),2.);
  float n=smoothstep(1.35,2.6,r);k=(1.-q.w)*(e>=1.||e<=0.?0.:1.)*(.25+.75*n)*(.35+.65*p.w);cl=mix(tint,ember(r,p.w),smoothstep(.1,.45,s))*mix(tone(vec3(1.,.25,.06)),vec3(1.),n);}
 else{vec3 n=normalize(vec3(p.x*2.,p.y,p.z)+1e-4),d=n*r0*(.80+.22*fract(p.w*7.3))+n*vec3(1.,.5,1.)*(1.+7.*p.w*p.w)*(1.-exp(-t*2.2));q=proj(at+d);k=(1.-q.w)*exp(-t*(1.5+1.6*fract(p.w*3.7)))*smoothstep(0.,.10,t)*(.35+.65*p.w)*1.7;cl=mix(mix(tint,tone(vec3(1.,.50,.16)),.5),tone(vec3(1.,.84,.60)),exp(-t*2.6));}
 w=(.9+1.5*p.w*p.w)*dp;gl_Position=q.z<.5?vec4(9.,9.,0.,1.):vec4(q.xy*vec2(R.y/R.x,1.),0.,1.);gl_PointSize=w+2.;c=vec4(cl*k*op,0.);}`;
export const KS = `#version 300 es
precision highp float;in vec4 c;in float w;out vec4 o;void main(){o=c*clamp(w*.5+.5-length(gl_PointCoord-.5)*(w+2.),0.,1.);}`;
// a galaxy in real space. Stars are round points; the same shader draws the faint gas between them (soft)
export const GV = `#version 300 es
in vec4 p;uniform vec3 C,U,V,N,col;uniform float rg,turn,dp,op,soft;out vec4 v;
${PROJ}float hs(float x){return fract(sin(x*91.7)*4375.5);}
void main(){float a=p.y+turn,sz=floor(p.w)*.01;vec4 q=proj(C+rg*(p.x*(cos(a)*U+sin(a)*V)+p.z*N));gl_Position=q.z<.5?vec4(9.,9.,0.,1.):vec4(q.xy*vec2(R.y/R.x,1.),0.,1.);
 float d=soft>.5?rg*sz*F*R.y/max(q.z,.5):sz*dp;gl_PointSize=min(d+2.,900.);float h=hs(p.y+p.x*7.);vec3 core=vec3(1.,.93,.82),k=mix(core,col,smoothstep(.02,.50,p.x));
 if(soft<.5)k=mix(k,h>.86?vec3(1.,.96,.92):h>.78?vec3(.70,.82,1.):h>.72?vec3(1.,.58,.50):k,.55*smoothstep(.15,.5,p.x));v=vec4(k*fract(p.w)*op,d*.5);}`;
export const GF = `#version 300 es
precision highp float;in vec4 v;uniform float soft;out vec4 o;void main(){float r=length(gl_PointCoord-.5);o=vec4(v.rgb*(soft>.5?exp(-r*r*17.)*smoothstep(.5,.34,r):clamp(v.a+.5-r*(v.a*2.+2.),0.,1.)),0.);}`;
