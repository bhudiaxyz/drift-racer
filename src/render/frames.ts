/**
 * Frames — a precomputed table of the racing surface's position and orientation along a circuit.
 *
 * Purpose
 *   The single source of where the road is in 3D: loops, corkscrews, jumps and banking included.
 *   Rendering, craft posing, the camera and scenery all sample it, so they agree, and sampling is
 *   allocation-free and cheap enough for every racer every frame.
 *
 * Highlights
 *   - The spline's lap fraction `u` matches core/ (progress / LAP_LENGTH), so state maps directly.
 *   - Orientation is a basis (right, up, tangent): stable over the top of a loop, where Euler
 *     angles flip. Banking is stored as sine and cosine so a full corkscrew roll interpolates.
 *   - `uAtLength` inverts the 3D arc length, so road segments are spaced evenly even where a
 *     loop makes the path far longer than the base spline.
 *
 * See also: core/track-engineering.ts (trackProfile), render/circuit.ts, render/racer.ts.
 */
import * as THREE from "three";
import type { TrackDefinition } from "../sim/circuits";
import { trackProfile } from "../sim/track";

/** Radius of the vertical loop in world units. */
const LOOP_RADIUS = 8.5;
const CORKSCREW_SWAY = 0.65;
const JUMP_HEIGHT = 5;

export interface Frame {
    /** Centre of the road surface. */
    p: THREE.Vector3;
    /** Direction of travel. */
    t: THREE.Vector3;
    /** Right-hand side, horizontal. */
    r: THREE.Vector3;
    /** Road normal: tangent x right. */
    n: THREE.Vector3;
    /** Banking, radians. */
    bank: number;
}

/** Creates a reusable frame to sample into. */
export const makeFrame = (): Frame => ({
    p: new THREE.Vector3(),
    t: new THREE.Vector3(),
    r: new THREE.Vector3(),
    n: new THREE.Vector3(),
    bank: 0,
});

export class TrackFrames {
    readonly curve: THREE.CatmullRomCurve3;
    /** Total length of the displaced racing surface in world units. */
    readonly length: number;
    private readonly count: number;
    private readonly pos: Float32Array;
    private readonly tan: Float32Array;
    private readonly right: Float32Array;
    private readonly bankSin: Float32Array;
    private readonly bankCos: Float32Array;
    private readonly cum: Float32Array;

    private readonly track: TrackDefinition;

    constructor(track: TrackDefinition, count = 1200) {
        this.track = track;
        this.count = count;
        this.curve = new THREE.CatmullRomCurve3(
            track.points.map((p) => new THREE.Vector3(p.x, p.y, p.z)),
            true,
            "catmullrom",
            0.45
        );
        this.pos = new Float32Array((count + 1) * 3);
        this.tan = new Float32Array((count + 1) * 3);
        this.right = new Float32Array((count + 1) * 3);
        this.bankSin = new Float32Array(count + 1);
        this.bankCos = new Float32Array(count + 1);
        this.cum = new Float32Array(count + 1);
        const point = new THREE.Vector3(),
            forward = new THREE.Vector3(),
            right = new THREE.Vector3();
        for (let i = 0; i <= count; i++) {
            const u = (i % count) / count,
                profile = trackProfile(track, u);
            this.curve.getPointAt(u, point);
            this.curve.getTangentAt(u, forward);
            forward.y = 0;
            forward.normalize();
            right.set(forward.z, 0, -forward.x);
            // The loop frame stays tied to the underlying course direction so it holds at the vertical apex.
            if (profile.loopAngle > 0) {
                point.addScaledVector(forward, LOOP_RADIUS * Math.sin(profile.loopAngle));
                point.y += LOOP_RADIUS * (1 - Math.cos(profile.loopAngle));
            }
            if (profile.corkscrewAngle > 0)
                point.addScaledVector(right, Math.sin(profile.corkscrewAngle) * CORKSCREW_SWAY);
            point.y += profile.jump * JUMP_HEIGHT;
            point.toArray(this.pos, i * 3);
            right.toArray(this.right, i * 3);
            this.bankSin[i] = Math.sin(profile.bank);
            this.bankCos[i] = Math.cos(profile.bank);
        }
        // Tangents by central difference of the displaced path; the lap seam wraps.
        for (let i = 0; i <= count; i++) {
            const a = (i - 1 + count) % count,
                b = (i + 1) % count;
            forward
                .set(
                    this.pos[b * 3] - this.pos[a * 3],
                    this.pos[b * 3 + 1] - this.pos[a * 3 + 1],
                    this.pos[b * 3 + 2] - this.pos[a * 3 + 2]
                )
                .normalize();
            forward.toArray(this.tan, i * 3);
            if (i > 0) {
                const dx = this.pos[i * 3] - this.pos[i * 3 - 3],
                    dy = this.pos[i * 3 + 1] - this.pos[i * 3 - 2],
                    dz = this.pos[i * 3 + 2] - this.pos[i * 3 - 1];
                this.cum[i] = this.cum[i - 1] + Math.hypot(dx, dy, dz);
            }
        }
        this.length = this.cum[count];
    }

    /** Samples the frame at lap fraction `u` (any real; it wraps). */
    at(u: number, out: Frame): Frame {
        const f = (((u % 1) + 1) % 1) * this.count,
            i = Math.min(this.count - 1, Math.floor(f)),
            k = f - i,
            a = i * 3,
            b = a + 3;
        const mix = (arr: Float32Array, o: number) => arr[a + o] + (arr[b + o] - arr[a + o]) * k;
        out.p.set(mix(this.pos, 0), mix(this.pos, 1), mix(this.pos, 2));
        out.t.set(mix(this.tan, 0), mix(this.tan, 1), mix(this.tan, 2)).normalize();
        out.r.set(mix(this.right, 0), 0, mix(this.right, 2)).normalize();
        out.n.crossVectors(out.t, out.r).normalize();
        const s = this.bankSin[i] + (this.bankSin[i + 1] - this.bankSin[i]) * k,
            c = this.bankCos[i] + (this.bankCos[i + 1] - this.bankCos[i]) * k;
        out.bank = Math.atan2(s, c);
        return out;
    }

    /** Lap fraction at a distance `s` along the displaced racing surface (wraps). */
    uAtLength(s: number): number {
        const target = ((s % this.length) + this.length) % this.length;
        let lo = 0,
            hi = this.count;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (this.cum[mid] < target) lo = mid + 1;
            else hi = mid;
        }
        const i = Math.max(1, lo),
            span = this.cum[i] - this.cum[i - 1] || 1;
        return (i - 1 + (target - this.cum[i - 1]) / span) / this.count;
    }

    /** The circuit's ground-plane outline, for the HUD map: `n` points as [x, z] pairs. */
    outline(n: number): [number, number][] {
        const out: [number, number][] = [],
            frame = makeFrame();
        for (let i = 0; i < n; i++) {
            this.at(i / n, frame);
            out.push([frame.p.x, frame.p.z]);
        }
        return out;
    }

    /** World position `lateral` units right of the centreline and `lift` above the surface. */
    place(u: number, lateral: number, lift: number, frame: Frame, target: THREE.Vector3): THREE.Vector3 {
        this.at(u, frame);
        return target.copy(frame.p).addScaledVector(frame.r, lateral).addScaledVector(frame.n, lift);
    }
}

const basis = new THREE.Matrix4(),
    roll = new THREE.Quaternion(),
    axisZ = new THREE.Vector3(0, 0, 1);
/** Orientation of the road surface at a frame: basis (right, up, tangent) rolled by banking plus `extraRoll`. */
export function frameQuaternion(frame: Frame, extraRoll: number, out: THREE.Quaternion): THREE.Quaternion {
    basis.makeBasis(frame.r, frame.n, frame.t);
    out.setFromRotationMatrix(basis);
    roll.setFromAxisAngle(axisZ, frame.bank + extraRoll);
    return out.multiply(roll);
}
