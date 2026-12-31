import {
	compileProgram,
	createMeshBuffers,
	loadTexture,
	selectProgram,
	uploadMesh,
} from "@shared/lib/water/gl";
import { MAX_RIPPLES, UNIFORMS } from "@shared/lib/water/lake-shaders";
import { mixByDusk, type WaterPainter } from "@shared/lib/water/water-stage";
import { WORDMARK_DOT, WORDMARK_PATH, WORDMARK_VIEW_BOX } from "@shared/ui/wordmark";
import dayUrl from "./bed-day.webp";
import maskUrl from "./bed-mask.webp";
import nightUrl from "./bed-night.webp";
import { type Bubble, scatter } from "./bubbles";

/** 底图的尺寸，和图里水线的高度。 */
const PICTURE = { width: 2172, height: 724, waterline: 287 };
/** 水面以上天的颜色，和 `--lake-sky` 一致；最后一项是从顶上淡入的高度。 */
const SKY = [
	[233 / 255, 246 / 255, 251 / 255, 170],
	[4 / 255, 35 / 255, 46 / 255, 170],
] as const;

/** 页脚各部分在画布里的位置，像素。 */
export interface BedLayout {
	/** 水面在哪。 */
	surface: number;
	/** 手写站名占的地方。 */
	word: { x: number; y: number; width: number; height: number };
	narrow: boolean;
}

/** 底图的缩放，和水面到湖底之间多出来的水深。样式里的高度按同一算法给出。 */
export function bedScale(width: number, narrow: boolean) {
	const scale = narrow ? 0.8 : Math.max(0.8, width / 1800);
	return { scale, extra: narrow ? 210 : 118 * scale };
}

const VERTEX = `attribute vec4 a;${UNIFORMS}
void main(){gl_Position=vec4(a.x*2.-1.,1.-a.y*2.,0.,1.);}`;

/**
 * `bed` 是图的左边、水线、缩放、多出来的水深；`word` 是站名的位置；`color` 是天。
 * `day`、`night` 是两张底图，`mask` 红是石头、绿是水、蓝是水草，`letters` 红是字、绿是 i 上的点。
 */
const SCENE = `${UNIFORMS}
uniform sampler2D day;uniform sampler2D night;uniform sampler2D mask;uniform sampler2D letters;
uniform vec4 bed;uniform vec4 word;uniform float dusk;
float ease(float a,float b,float x){x=clamp((x-a)/(b-a),0.,1.);return x*x*(3.-2.*x);}
float swell(float x){
	float y=sin(x*.0105+time*.85)*3.2+sin(x*.0231-time*1.25)*1.9+sin(x*.0047+time*.4)*2.6;
	for(int i=0;i<${MAX_RIPPLES};i++){
		vec4 r=ripples[i];if(r.w<=0.||r.z>=2.2)continue;
		float z=(abs(x-r.x)-r.z*330.)/40.;
		if(z<3.)y+=r.w*exp(-r.z*1.6-z*z)*cos(z*2.2);
	}
	return y;
}
vec2 lettering(vec2 q){
	vec2 u=(q-word.xy)/word.zw;
	if(u.x<0.||u.x>1.||u.y<0.||u.y>1.)return vec2(0.);
	vec4 t=texture2D(letters,u);
	return vec2(max(t.r,t.g),t.g);
}
vec3 picture(vec2 p){
	vec2 u=p/vec2(${PICTURE.width}.,${PICTURE.height}.);
	if(dusk<=.002)return texture2D(day,u).rgb;
	if(dusk>=.998)return texture2D(night,u).rgb;
	return mix(texture2D(day,u).rgb,texture2D(night,u).rgb,dusk);
}
vec3 masks(vec2 p){return texture2D(mask,p/vec2(${PICTURE.width}.,${PICTURE.height}.)).rgb;}
vec3 scene(vec2 q,float sharp){
	float s=bed.z,wave=swell(q.x),level=(q.y-bed.y)/s+${PICTURE.waterline}.,d=q.y-bed.y,t=time;
	vec2 bend=vec2(sin(q.y*.034+t*1.15+sin(q.x*.011+t*.3)*1.4)*2.4+sin(q.y*.081-t*1.7)*.9,
		sin(q.x*.021+t*.95+q.y*.013)*1.7)*ease(6.,70.,d)*sharp;
	float near=exp(-pow((level-292.)/74.,2.));
	vec2 p=vec2((q.x-bed.x+bend.x)/s,level+(bend.y-wave*near)/s);
	float deep=p.y-bed.w/s,water=p.y>330.?1.:masks(p).g;
	vec3 c=color.rgb;
	// 水面附近用原图；中间多出来的水深把水面下那一带拉长来填；到底再接回原图
	if(p.y>236.&&p.y<360.)c=mix(c,picture(p),ease(236.,246.,p.y));
	float shallow=1.-ease(316.,356.,p.y);
	if(shallow<1.){
		vec2 z=vec2(1086.+(p.x-1086.)/2.1+sin(t*.07)*16.,322.+(p.y-322.)/1.9);
		z.y=min(z.y,520.);
		c=mix(picture(z),c,shallow);
	}
	float stone=0.,floor_=ease(338.,398.,deep);
	if(floor_>0.){
		vec2 b=vec2(p.x-bend.x*.6/s,deep-bend.y*.6/s);
		b.x+=masks(b).b*(sin(t*.9+b.x*.021)*5.+sin(t*1.7+b.y*.03)*1.6);
		b.y=min(b.y,722.);
		c=mix(c,picture(b),floor_);
		stone=masks(b).r*floor_;
	}
	if(water>0.&&d>-20.){
		float under=max(d,0.),a=(q.x-size.x*.5)/(1.+under/760.)+d*.16;
		float rays=ease(.7,2.5,sin(a*.0091+t*.13)+.8*sin(a*.0213-t*.19)+.55*sin(a*.047+t*.11)+.3*sin(a*.093-t*.23))
			*exp(-under/330.)*ease(4.,70.,d);
		c=1.-(1.-c)*(1.-mix(vec3(.62,.6,.42),vec3(.10,.32,.40),dusk)*rays*(1.-.5*stone));
		if(stone>.02){
			// 石头上晃动的网状光斑
			vec2 v=vec2(q.x,q.y*1.5)*.021,i=v;float tt=t*.55,f=0.;
			for(int n=0;n<3;n++){
				float k=tt*(1.-.3/float(n+1));
				i=v+vec2(cos(k-i.x)+sin(k+i.y),sin(k-i.y)+cos(k+i.x));
				f+=1./length(vec2(v.x/(sin(i.x+k)/.13),v.y/(cos(i.y+k)/.13))+.001);
			}
			f=clamp(pow(f/3.*.62,1.6),0.,1.);
			vec3 dim=c*(1.-.1*stone);
			c=mix(dim,dim+mix(vec3(.5,.49,.36),vec3(.16,.42,.46),dusk)*f,stone);
		}
	}
	float sunset=dusk*(1.-dusk)*4.;
	if(sunset>.01)c=mix(c,c*vec3(1.12,.86,.8)+vec3(.30,.11,.04)*exp(-abs(d+20.)/170.),sunset*.75);
	vec2 letter=lettering(q+vec2(bend.x*1.7,-3.*sin(q.x*.009-t*.85)-wave*.55+bend.y*1.2));
	if(letter.x>.003){
		vec3 dry=mix(mix(vec3(.043,.424,.549),vec3(.91,.957,.973),dusk),
			mix(vec3(.90,.33,.22),vec3(1.,.5,.42),dusk),letter.y);
		vec3 wet=mix(mix(vec3(.0,.25,.40),c,.18),mix(vec3(.62,.86,.93),c,.38),dusk);
		wet=mix(wet,dry,letter.y*.75);
		wet=mix(wet,c,ease(0.,150.,d)*.3);
		c=mix(c,mix(dry,wet,water),letter.x);
		c=mix(c,vec3(1.),(1.-abs(water*2.-1.))*letter.x*.75);
	}
	return c;
}`;

const BED_FRAGMENT = `${SCENE}
void main(){
	vec2 q=vec2(gl_FragCoord.x,size.y*ratio-gl_FragCoord.y)/ratio;
	float a=ease(0.,color.a,q.y);
	gl_FragColor=vec4(scene(q,1.)*a,a);
}`;

/** `bubble` 是圆心、半径、是否被指着。 */
const BUBBLE_VERTEX = `attribute vec4 a;${UNIFORMS}
uniform vec4 bubble;varying vec2 v;
void main(){
	v=(a.xy*2.-1.)*1.06;
	vec2 p=bubble.xy+v*bubble.z;
	gl_Position=vec4(p.x/size.x*2.-1.,1.-p.y/size.y*2.,0.,1.);
}`;

/** 气泡里看得见后面的水，倒着、缩着，边上一圈亮。很小的只画一个亮环。 */
const BUBBLE_FRAGMENT = `${SCENE}
uniform vec4 bubble;varying vec2 v;
void main(){
	float l=length(v),r=bubble.z;
	if(l>1.05)discard;
	float a=1.-ease(1.-1.6/(r*ratio),1.+.4/(r*ratio),l);
	vec3 bright=mix(vec3(1.),vec3(.72,.95,1.),dusk);
	if(r<7.){
		gl_FragColor=vec4(bright,1.)*a*(.14+.5*ease(.35,.95,l)+.5*(1.-ease(.0,.35,length(v-vec2(-.35,-.38)))))*mix(.9,.6,dusk);
		return;
	}
	vec3 c=scene(bubble.xy+v*r*mix(-.55,1.05,ease(.35,1.,l)),.6);
	float rim=ease(.62,1.,l),up=.5-.5*v.y/max(l,.01);
	c=mix(c,c*1.12+.05,1.-rim);
	c=mix(c,bright,rim*rim*mix(.26,.62,up)+bubble.w*.12);
	c=mix(c,bright,(1.-ease(.05,.11,abs(l-.74)))*ease(.72,.95,dot(v/max(l,.01),vec2(-.707,-.707)))*.95);
	c=mix(c,bright,(1.-ease(.03,.09,length(v-vec2(.42,.5))))*.7);
	gl_FragColor=vec4(c,1.)*a;
}`;

const LETTERS = `data:image/svg+xml,${encodeURIComponent(
	`<svg xmlns="http://www.w3.org/2000/svg" width="1330" height="515" viewBox="${WORDMARK_VIEW_BOX}"><rect x="8" y="6" width="266" height="103" fill="black"/><path fill="red" d="${WORDMARK_PATH}"/><circle cx="${WORDMARK_DOT.cx}" cy="${WORDMARK_DOT.cy}" r="5.7" fill="lime"/></svg>`,
)}`;

const TEXTURES = { day: dayUrl, night: nightUrl, mask: maskUrl, letters: LETTERS };

export interface BedPainterOptions {
	layout: () => BedLayout;
	/** 每帧先调用，气泡走到哪了就画到哪。 */
	advance: (elapsed: number) => readonly Bubble[];
	/** 被指着的那个，画在最上面。 */
	pointed: () => string | null;
}

/** 页脚的水下：水面、光柱、石头上的光、水草，手写站名半截泡在水里，气泡往上升。 */
export function createBedPainter(
	gl: WebGLRenderingContext,
	redraw: () => void,
	{ layout, advance, pointed }: BedPainterOptions,
): WaterPainter | null {
	const bedProgram = compileProgram(gl, VERTEX, BED_FRAGMENT);
	const bubbleProgram = compileProgram(gl, BUBBLE_VERTEX, BUBBLE_FRAGMENT);
	if (!bedProgram || !bubbleProgram) return null;
	const locate = (program: WebGLProgram) => {
		const at = (name: string) => gl.getUniformLocation(program, name);
		return {
			program,
			size: at("size"),
			ratio: at("ratio"),
			time: at("time"),
			ripples: at("ripples[0]"),
			color: at("color"),
			bed: at("bed"),
			word: at("word"),
			dusk: at("dusk"),
			bubble: at("bubble"),
			samplers: (Object.keys(TEXTURES) as (keyof typeof TEXTURES)[]).map(at),
		};
	};
	const bed = locate(bedProgram);
	const drop = locate(bubbleProgram);
	const buffers = createMeshBuffers(gl);
	uploadMesh(gl, buffers, {
		vertices: new Float32Array([0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0]),
		indices: new Uint16Array([0, 1, 2, 1, 3, 2]),
	});
	const textures = Object.values(TEXTURES).map((source) => loadTexture(gl, source, redraw));

	return {
		draw({ width, height, ratio, time, elapsed, dusk, ripples }) {
			if (textures.some(({ texture }) => texture === null)) return false;
			const { surface, word, narrow } = layout();
			const { scale, extra } = bedScale(width, narrow);
			const [eased] = mixByDusk([0], [1], dusk);
			const select = (used: ReturnType<typeof locate>) => {
				selectProgram(gl, used.program, buffers);
				for (const [index, { texture }] of textures.entries()) {
					gl.activeTexture(gl.TEXTURE0 + index);
					gl.bindTexture(gl.TEXTURE_2D, texture);
					gl.uniform1i(used.samplers[index], index);
				}
				gl.uniform2f(used.size, width, height);
				gl.uniform1f(used.ratio, ratio);
				gl.uniform1f(used.time, time);
				gl.uniform4fv(used.ripples, ripples);
				gl.uniform4fv(used.color, mixByDusk(SKY[0], SKY[1], dusk));
				gl.uniform4f(
					used.bed,
					width / 2 - PICTURE.width * scale * (narrow ? 0.285 : 0.5),
					surface,
					scale,
					extra,
				);
				gl.uniform4f(used.word, word.x, word.y, word.width, word.height);
				gl.uniform1f(used.dusk, eased);
			};
			const quad = () => gl.drawElements(gl.TRIANGLES, buffers.count, gl.UNSIGNED_SHORT, 0);

			select(bed);
			quad();
			select(drop);
			// 零星的小气泡，不对应文章
			const depth = height - surface;
			for (let index = 0; index < (narrow ? 14 : 30); index++) {
				const speed = 16 + 22 * scatter(index * 3.3);
				const travelled = time * speed + scatter(index * 9.1) * depth;
				const risen = travelled % depth;
				const lap = Math.floor(travelled / depth);
				const size = Math.min(1, (depth - risen) / 30, risen / 20);
				gl.uniform4f(
					drop.bubble,
					scatter(index * 1.7 + lap) * width + Math.sin(time * 1.2 + index) * 5,
					height - risen,
					(1.6 + 2.8 * scatter(index * 2.2)) * size + 0.01,
					0,
				);
				quad();
			}
			const on = pointed();
			const bubbles = [...advance(elapsed)].sort(
				(a, b) => Number(a.id === on) - Number(b.id === on),
			);
			for (const bubble of bubbles) {
				if (bubble.radius <= 1) continue;
				gl.uniform4f(
					drop.bubble,
					bubble.x,
					bubble.y,
					bubble.radius,
					bubble.id === on ? 1 : 0,
				);
				quad();
			}
			return true;
		},
	};
}
