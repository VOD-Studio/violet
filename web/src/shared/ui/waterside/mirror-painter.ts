import {
	compileProgram,
	createMeshBuffers,
	loadTexture,
	selectProgram,
	uploadMesh,
} from "@shared/lib/water/gl";
import { UNIFORMS } from "@shared/lib/water/lake-shaders";
import { mixByDusk, type WaterPainter } from "@shared/lib/water/water-stage";

/** 立在水边的一张封面，坐标相对倒影这一层。 */
export interface MirrorItem {
	key: string;
	/** 小图的地址；没有封面时为空，倒影用占位的水色。 */
	source: string | null;
	/** 作者选定的画面，占原图的比例。 */
	crop: { x: number; y: number; w: number; h: number } | null;
	x: number;
	width: number;
	height: number;
	/** 还在水里的那一截。 */
	sunk: number;
}

/** 水线在这一层里的高度，封面底边就在这里。 */
export const WATERLINE = 6;
/** 倒影最深能看到的像素，没有指定时。 */
export const MIRROR_DEPTH = 188;
const TINT = [
	[0.79, 0.895, 0.93, 0.8],
	[0.05, 0.16, 0.21, 0.62],
] as const;
/** 没有封面时倒影的颜色，与封面占位的水色相近。 */
const PLACEHOLDER = new Uint8Array([12, 108, 142]);

const VERTEX = `attribute vec4 a;${UNIFORMS}
uniform vec4 quad;
void main(){
	vec2 p=vec2(mix(quad.x-16.,quad.x+quad.z+16.,a.x),quad.y-4.+a.y*(quad.w+4.));
	gl_Position=vec4(p.x/size.x*2.-1.,1.-p.y/size.y*2.,0.,1.);
}`;

/**
 * 把封面倒过来，一行一行左右错开，越远错得越多、越淡；水边有一条细亮线。
 *
 * `quad` 是左边、水线、宽、倒影多深；`image` 是贴图上取哪一块；
 * `cover` 是封面多高、沉下去多少、亮线多亮、露出多少。
 */
const FRAGMENT = `${UNIFORMS}
uniform sampler2D picture;uniform vec4 quad;uniform vec4 image;uniform vec4 cover;
float ease(float a,float b,float x){x=clamp((x-a)/(b-a),0.,1.);return x*x*(3.-2.*x);}
void main(){
	vec2 q=vec2(gl_FragCoord.x,size.y*ratio-gl_FragCoord.y)/ratio;
	float d=q.y-quad.y,g=0.;
	for(int i=0;i<7;i++){
		vec4 r=ripples[i];if(r.w<=0.||r.z>=2.2)continue;
		float z=(length(q-r.xy)+1.-r.z*430.)/46.;
		if(abs(z)<3.)g+=r.w*exp(-r.z*1.5-z*z)*cos(z*2.4);
	}
	float t=time,m=1.+d*.05,n=q.x*.006;
	float dx=m*(sin(d*.19-t*1.7+n)+.55*sin(d*.41+t*1.3+n*2.3)+.5*sin(q.x*.019+t*.8+d*.07))+g*.9;
	float dy=m*.7*sin(q.x*.015+d*.1+t*1.2)+g*1.3;
	float edge=1.3*sin(q.x*.047+t*1.6)+.9*sin(q.x*.019-t);
	float x=(q.x+dx-quad.x)/quad.z,y=1.-(cover.y+max(0.,d+dy))/cover.x,f=clamp(1.-d/quad.w,0.,1.);
	vec3 c=texture2D(picture,image.xy+vec2(clamp(x,0.,1.),clamp(y,0.,1.))*image.zw).rgb;
	float sheen=ease(.55,1.,sin(d*.36-t*1.9+2.6*sin(q.x*.011+t*.5+d*.03)))*(.12+.5*(1.-f));
	c=mix(c,color.rgb,.12+.34*(1.-f)+sheen*.6);
	float a=pow(f,1.25)*color.a
		*ease(-.004-d*.0001,.006+d*.0002,x)*ease(-.004-d*.0001,.006+d*.0002,1.-x)
		*ease(-.01,.02,y)*ease(edge-.8,edge+.8,d);
	float w=(1.-ease(.5,1.7,abs(d-edge-.6)))*ease(-14.,6.,q.x-quad.x)*ease(-14.,6.,quad.x+quad.z-q.x)
		*cover.z*cover.w;
	gl_FragColor=vec4(mix(c,vec3(1.),w)*max(a,w),max(a,w));
}`;

/** 一排封面在水里的影子。`items` 和 `depth` 每帧都会读，封面动的时候影子跟着走。 */
export function createMirrorPainter(
	gl: WebGLRenderingContext,
	redraw: () => void,
	items: () => readonly MirrorItem[],
	depth: () => number = () => MIRROR_DEPTH,
): WaterPainter | null {
	const program = compileProgram(gl, VERTEX, FRAGMENT);
	if (!program) return null;
	const at = (name: string) => gl.getUniformLocation(program, name);
	const uniform = {
		size: at("size"),
		ratio: at("ratio"),
		time: at("time"),
		ripples: at("ripples[0]"),
		color: at("color"),
		picture: at("picture"),
		quad: at("quad"),
		image: at("image"),
		cover: at("cover"),
	};
	const buffers = createMeshBuffers(gl);
	uploadMesh(gl, buffers, {
		vertices: new Float32Array([0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0]),
		indices: new Uint16Array([0, 1, 2, 1, 3, 2]),
	});
	const placeholder = gl.createTexture();
	gl.bindTexture(gl.TEXTURE_2D, placeholder);
	gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, PLACEHOLDER);
	const pictures = new Map<string, ReturnType<typeof loadTexture>>();
	const pictureOf = (source: string | null) => {
		if (!source) return { texture: placeholder, aspect: 1 };
		const known = pictures.get(source);
		if (known) return known;
		const picture = loadTexture(gl, source, redraw);
		pictures.set(source, picture);
		return picture;
	};

	return {
		draw({ width, height, ratio, time, dusk, ripples }) {
			selectProgram(gl, program, buffers);
			gl.activeTexture(gl.TEXTURE0);
			gl.uniform1i(uniform.picture, 0);
			gl.uniform2f(uniform.size, width, height);
			gl.uniform1f(uniform.ratio, ratio);
			gl.uniform1f(uniform.time, time);
			gl.uniform4fv(uniform.ripples, ripples);
			gl.uniform4fv(uniform.color, mixByDusk(TINT[0], TINT[1], dusk));
			const [glint] = mixByDusk([0.95], [0.5], dusk);
			for (const item of items()) {
				const { texture, aspect } = pictureOf(item.source);
				const shown = item.height - item.sunk;
				if (!texture || shown < 2 || item.x > width || item.x + item.width < 0) continue;
				gl.bindTexture(gl.TEXTURE_2D, texture);
				gl.uniform4f(
					uniform.quad,
					item.x,
					WATERLINE,
					item.width,
					Math.min(shown * 0.72, depth()),
				);
				gl.uniform4fv(uniform.image, coverRegion(item, aspect));
				gl.uniform4f(uniform.cover, item.height, item.sunk, glint, Math.min(1, shown / 30));
				gl.drawElements(gl.TRIANGLES, buffers.count, gl.UNSIGNED_SHORT, 0);
			}
		},
	};
}

/** 封面按 `object-fit: cover` 居中裁切后，用到贴图上的哪一块：左、上、宽、高。 */
export function coverRegion(
	{ width, height, crop }: Pick<MirrorItem, "width" | "height" | "crop">,
	aspect: number,
): [number, number, number, number] {
	const { x, y, w, h } = crop ?? { x: 0, y: 0, w: 1, h: 1 };
	const picture = (aspect * w) / h;
	const box = width / height;
	const wide = Math.min(1, box / picture);
	const tall = Math.min(1, picture / box);
	return [x + (w * (1 - wide)) / 2, y + (h * (1 - tall)) / 2, w * wide, h * tall];
}
