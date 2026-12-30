/** 湖面着色器。坐标都是湖面内的 CSS 像素，原点在左上角。 */

export const MAX_RIPPLES = 7;

export const UNIFORMS = `precision highp float;
uniform vec2 size;uniform float ratio;uniform float time;uniform vec4 ripples[${MAX_RIPPLES}];uniform vec4 color;`;

/** 三层长涌，加上每一圈往外走的水波。`energy` 是这里正有多少水波经过。 */
const SWELL = `${UNIFORMS}
attribute vec4 a;uniform float reveal;varying vec3 edge;float energy;
float ease(float t){t=clamp(t,0.,1.);return t*t*(3.-2.*t);}
float surface(float x,float y0){
	float t=time*.3;
	float y=y0+sin(x*.0052+y0*.021+t)*9.+sin(x*.0117-y0*.013-t*1.6)*4.5+sin(x*.0021+y0*.006+t*.5)*13.;
	energy=0.;
	for(int i=0;i<${MAX_RIPPLES};i++){
		vec4 r=ripples[i];if(r.w<=0.||r.z>=2.2)continue;
		vec2 d=vec2(x,y0)-r.xy;float z=(length(d)+1.-r.z*430.)/46.;if(abs(z)>=3.)continue;
		float near=exp(-z*z),fade=exp(-r.z*1.5);
		y+=r.w*near*cos(z*2.4)*fade*(d.y>0.?1.:-1.)*min(1.,abs(d.y)/30.+.35);
		energy+=near*min(1.,fade*r.w/7.);
	}
	return y;
}
vec4 place(vec2 p){return vec4(p.x/size.x*2.-1.,1.-p.y/size.y*2.,0.,1.);}`;

/** 边缘按到中线的距离抗锯齿，不需要开多重采样。 */
const SOFT_EDGE = `${UNIFORMS}
varying vec3 edge;
void main(){float alpha=clamp((edge.y-abs(edge.x))*ratio+.5,0.,1.)*edge.z*color.a;gl_FragColor=vec4(color.rgb*alpha,alpha);}`;

/** 顶点：x、这一层在高度上的比例、第几排（上沿外、上沿内、底）、深浅。 */
export const LAKE_VERTEX = `${SWELL}
void main(){
	float y=surface(a.x*1.25+a.y*900.,size.y*a.y)+sin(a.x*.004+a.y*9.+time*.1)*26.;
	edge=vec3(a.z<.5?51.:a.z<1.5?49.:0.,50.,a.w);
	gl_Position=place(vec2(a.x,a.z<.5?y-1.:a.z<1.5?y+1.:size.y+60.));
}`;
export const LAKE_FRAGMENT = SOFT_EDGE;

/** 顶点：x、原来的高度、上沿还是下沿、这一行的随机数。水线时宽时窄，水波经过时变宽。 */
export const LINE_VERTEX = `${SWELL}
float thickness(float seed,float x,float y0){
	float t=time*.42;
	float s=sin(x*.0104+seed*41.+t)+.75*sin(x*.0163-seed*23.-t*1.4)+.8*sin(x*.0033+y0*.011+seed*1.6+t*.5);
	return ease((s+energy*1.5-.55)/1.5)*(.8+energy*.3);
}
void main(){
	float y=surface(a.x,a.y),w=thickness(a.w,a.x,a.y),shown=1.;
	if(reveal>.5){
		shown=0.;
		for(int i=0;i<${MAX_RIPPLES};i++){
			vec4 r=ripples[i];if(r.w<=0.)continue;
			shown=max(shown,ease((r.z*560.+70.-distance(vec2(a.x,y),r.xy))/170.)*ease((5.4-r.z)/2.6));
		}
	}
	edge=vec3(a.z*(w+1.),w,min(1.,w/.3)*shown);
	gl_Position=place(vec2(a.x,y+a.z*(w+1.)));
}`;
export const LINE_FRAGMENT = SOFT_EDGE;
