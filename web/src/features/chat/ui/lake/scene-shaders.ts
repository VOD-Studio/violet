/**
 * 落墨、水底的光和水珠的着色器：都是铺满画面的一张图，按时间慢慢挪动取样的位置。
 * `cover` 是背景图铺满后的左、上、宽、高，与静止图的摆放一致，换上来看不出接缝。
 */
import { MAX_RIPPLES, UNIFORMS } from "@shared/lib/water/lake-shaders";

export const SCENE_VERTEX = "attribute vec4 a;void main(){gl_Position=vec4(a.xy,0.,1.);}";

/** `push` 是水波经过时把画面推开的像素。 */
const PIXEL = `${UNIFORMS}
uniform sampler2D image;
uniform vec4 cover;
uniform float dark;
vec2 point(){
	return vec2(gl_FragCoord.x,size.y*ratio-gl_FragCoord.y)/ratio;
}
float push(vec2 q){
	float h=0.;
	for(int i=0;i<${MAX_RIPPLES};i++){
		vec4 r=ripples[i];
		if(r.w>0.&&r.z<2.2){
			vec2 v=q-r.xy;
			float d=length(v)+1.,z=(d-r.z*430.)/46.;
			if(abs(z)<3.)h+=r.w*exp(-r.z*1.5-z*z)*cos(z*2.4)*v.y/sqrt(v.y*v.y+196.);
		}
	}
	return h;
}
float soft(float a,float b,float x){
	x=clamp((x-a)/(b-a),0.,1.);
	return x*x*(3.-2.*x);
}
vec3 rgb(float r,float g,float b){
	return vec3(r,g,b)/255.;
}`;

/** 墨在水里慢慢舒卷，一层大的弯带着一层小的弯。 */
export const INK_FRAGMENT = `${PIXEL}
void main(){
	vec2 q=point();
	q.y+=push(q)*1.3;
	vec2 p=(q-cover.xy)/cover.zw*vec2(1920.,1200.);
	float t=time*1.35;
	p+=34.*vec2(sin(p.y*.0043+t*.17)+.5*sin(p.y*.0104-t*.23+p.x*.0037),cos(p.x*.0039-t*.14)+.5*cos(p.x*.0091+t*.21+p.y*.0046));
	p+=13.*vec2(sin(p.y*.0171-t*.31+p.x*.006),cos(p.x*.0152+t*.27-p.y*.0071));
	float d=texture2D(image,clamp(p/vec2(1920.,1200.),0.,1.)).r*2.6238;
	d*=.94+.13*sin(t*.13+p.x*.0021-p.y*.0016);
	vec3 c=dark<.5?rgb(227.,238.,242.)*exp(-.25*d*vec3(1.,.4,.26)):mix(rgb(11.,32.,41.),rgb(28.,92.,114.),clamp(d*.46,0.,1.));
	gl_FragColor=vec4(c,1.);
}`;

/** 两张同样的光网各自晃，叠在一起的地方才亮，光斑会聚拢又散开。 */
export const LIGHT_FRAGMENT = `${PIXEL}
float caustic(vec2 p){
	return texture2D(image,clamp(p/vec2(1920.,1200.),0.,1.)).r;
}
void main(){
	vec2 q=point();
	q.y+=push(q)*1.6;
	vec2 u=(q-cover.xy)/cover.zw,p=u*vec2(1920.,1200.);
	float t=time*1.15;
	vec2 a=vec2(sin(p.y*.0072+t*.43)+.6*sin(p.y*.017-t*.61+p.x*.009),cos(p.x*.0066-t*.37)+.6*cos(p.x*.0158+t*.55-p.y*.008)),b=vec2(cos(p.y*.0081-t*.39+1.7),sin(p.x*.0075+t*.46+.6));
	float c1=caustic(p+a*15.),c2=caustic(vec2(1920.-p.x,p.y)*.93+vec2(60.,40.)+b*17.),c=c1*.62+sqrt(c1*c2)*.62;
	c*=.93+.14*sin(t*.5+p.x*.004+p.y*.003);
	float m=soft(.12,.95,u.x*.95+(1.-u.y)*.35-.08),Q=c*m;
	vec3 o=dark<.5?mix(mix(rgb(222.,235.,241.),rgb(203.,225.,234.),m*.6),rgb(251.,254.,253.),clamp(Q*.9,0.,1.)):mix(mix(rgb(11.,32.,41.),rgb(10.,38.,50.),m),rgb(58.,129.,153.),clamp(Q*.62,0.,1.));
	gl_FragColor=vec4(o,1.);
}`;

/** 一次最多几颗水珠往下滑，与 `drop-slides.ts` 一致。 */
export const MAX_SLIDES = 3;

/**
 * 水珠大多不动；滑下去的那颗擦出一道干净的水痕，留下几粒小的，过一会儿又凝满。
 * `beads` 是每颗的横向位置、现在的高度、半径、出发的高度；`trails` 是摆动的相位、平均速度、拉长的程度、水痕多久凝满。
 * `cells` 记着每个像素属于哪颗静止的水珠：圆心和半径。
 */
export const DROPS_FRAGMENT = `${PIXEL}
uniform vec4 beads[${MAX_SLIDES}];
uniform vec4 trails[${MAX_SLIDES}];
uniform sampler2D cells;
float track(float y,vec4 l,vec4 m){
	return l.x+7.*sin(y*.012+m.x)+2.6*sin(y*.031+m.x*2.);
}
vec4 bead(vec2 d,vec2 r,float k){
	vec2 e=d/r;
	float q=1.-dot(e,e);
	if(q<=0.)return vec4(0.);
	float s=sqrt(max(q,.03));
	vec2 g=-k*min(r.x,r.y)*(d/(r*r))/s;
	float nz=1./sqrt(1.+dot(g,g));
	vec2 n=-g*nz;
	float v=clamp(.5-n.y*.62-n.x*.18,0.,1.),rim=clamp((1.-nz)*1.5,0.,1.);
	rim*=rim;
	vec3 T0=dark<.5?rgb(195.,219.,228.):rgb(13.,40.,51.),B0=dark<.5?rgb(241.,248.,250.):rgb(24.,62.,76.),E0=dark<.5?rgb(169.,202.,215.):rgb(8.,24.,31.),H0=dark<.5?vec3(1.):rgb(79.,132.,148.);
	vec3 c=mix(mix(T0,B0,v),E0,rim*.55);
	vec3 N=vec3(n,nz);
	c=mix(c,H0,soft(.955,.99,dot(N,vec3(-.521,-.661,.541))));
	c=mix(c,H0,soft(.9,1.,dot(N,vec3(.469,.646,.625)))*.5);
	return vec4(c,soft(0.,.09,q));
}
void main(){
	vec2 q=point(),u=(q-cover.xy)/cover.zw;
	float z=cover.z/1920.;
	vec3 c=texture2D(image,clamp(u,0.,1.)).rgb,b=dark<.5?rgb(223.,236.,241.):rgb(11.,32.,41.),s0=dark<.5?rgb(169.,198.,210.):rgb(7.,24.,32.);
	vec3 o3=texture2D(cells,clamp(u,0.,1.)).rgb;
	vec2 oc=o3.rg*cover.zw+cover.xy;
	float od=o3.b*127.5*z;
	for(int i=0;i<${MAX_SLIDES};i++){
		vec4 l=beads[i],m=trails[i];
		if(l.z<=0.)continue;
		float r=l.z,x=track(q.y,l,m),age=(l.y-q.y)/m.y,w=r*.78*(1.-.25*soft(0.,9.,age));
		if(od>0.){
			float ax=track(oc.y,l,m),ag=(l.y+r*.7+od*.6-oc.y)/m.y;
			if(abs(oc.x-ax)<w+od*.82&&ag>0.&&oc.y>l.w-r*.6)c=mix(c,b,soft(0.,.16,ag)*(1.-soft(6.+4.*fract(oc.x*.37),m.w,ag))*step(.01,l.z));
		}
		if(q.y<l.y&&q.y>l.w-r*.4){
			float f=1.-soft(5.,m.w,age);
			float cy=q.y/(21.*z+5.),id=floor(cy);
			for(int j=0;j<2;j++){
				float n=id+float(j)-.5+.0,h=fract(sin(n*91.7+m.x*13.)*4375.5),g=fract(h*57.3);
				if(h>.42){
					vec2 o=vec2(0.,(n+.5+(g-.5)*.5)*(21.*z+5.));
					o.x=track(o.y,l,m)+(g-.5)*w*.9;
					if(o.y<l.y-r&&o.y>l.w){
						float R0=(1.+h*h*3.6)*z*1.1;
						vec4 e=bead(q-o,vec2(R0,R0*1.08),.6);
						c=mix(c,e.rgb,e.a*f);
					}
				}
			}
		}
		float hx1=track(l.y,l,m);
		vec2 d=q-vec2(hx1,l.y);
		float up=max(0.,-d.y)/r,W=1.-.2*up*up*.5;
		vec2 rr=vec2(r*W,d.y<0.?r*(1.1+m.z*.32):r*1.02);
		vec2 ds=d-vec2(3.,5.)*z;
		float sh=(1.-soft(.55,1.3,length(ds/rr)));
		c=mix(c,s0,sh*.42*soft(0.,6.,r));
		vec4 e=bead(d,rr,.52);
		c=mix(c,e.rgb,e.a);
	}
	gl_FragColor=vec4(c,1.);
}`;
