//#region ui/node_modules/svelte/src/internal/shared/utils.js
var e = Array.isArray, t = Array.prototype.indexOf, n = Array.prototype.includes, r = Array.from, i = Object.defineProperty, a = Object.getOwnPropertyDescriptor, o = Object.getOwnPropertyDescriptors, s = Object.prototype, c = Array.prototype, l = Object.getPrototypeOf, u = Object.isExtensible, d = () => {};
function f(e) {
	for (var t = 0; t < e.length; t++) e[t]();
}
function p() {
	var e, t;
	return {
		promise: new Promise((n, r) => {
			e = n, t = r;
		}),
		resolve: e,
		reject: t
	};
}
function m(e, t, n = !1) {
	return e === void 0 ? n ? t() : t : e;
}
function h(e, t) {
	if (Array.isArray(e)) return e;
	if (t === void 0 || !(Symbol.iterator in e)) return Array.from(e);
	let n = [];
	for (let r of e) if (n.push(r), n.length === t) break;
	return n;
}
//#endregion
//#region ui/node_modules/svelte/src/internal/client/constants.js
var g = 1 << 24, _ = 1024, v = 2048, y = 4096, b = 8192, x = 16384, ee = 32768, te = 1 << 25, S = 65536, ne = 1 << 19, re = 1 << 20, ie = 1 << 25, ae = 1 << 21, oe = 1 << 22, se = 1 << 23, ce = Symbol("$state"), le = Symbol("component"), ue = Symbol("legacy props"), de = Symbol(""), fe = Symbol("attributes"), pe = Symbol("class"), me = Symbol("style"), he = Symbol("text"), ge = Symbol("form reset"), _e = new class extends Error {
	name = "StaleReactionError";
	message = "The reaction that called `getAbortSignal()` was re-run or destroyed";
}(), ve = !!globalThis.document?.contentType && /* @__PURE__ */ globalThis.document.contentType.includes("xml"), ye = {}, C = Symbol("uninitialized"), be = "http://www.w3.org/1999/xhtml", xe = "http://www.w3.org/2000/svg", Se = "http://www.w3.org/1998/Math/MathML";
function Ce() {
	console.warn("https://svelte.dev/e/derived_inert");
}
function w(e) {
	console.warn("https://svelte.dev/e/hydration_mismatch");
}
function we() {
	console.warn("https://svelte.dev/e/select_multiple_invalid_value");
}
function Te() {
	console.warn("https://svelte.dev/e/svelte_boundary_reset_noop");
}
//#endregion
//#region ui/node_modules/svelte/src/internal/client/dom/hydration.js
var T = !1;
function Ee(e) {
	T = e;
}
var E;
function De(e) {
	if (e === null) throw w(), ye;
	return E = e;
}
function D() {
	return De(/* @__PURE__ */ on(E));
}
function O(e) {
	if (T) {
		if (/* @__PURE__ */ on(E) !== null) throw w(), ye;
		E = e;
	}
}
function Oe(e = 1) {
	if (T) {
		for (var t = e, n = E; t--;) n = /* @__PURE__ */ on(n);
		E = n;
	}
}
function k(e = !0) {
	for (var t = 0, n = E;;) {
		if (n.nodeType === 8) {
			var r = n.data;
			if (r === "]") {
				if (t === 0) return n;
				--t;
			} else (r === "[" || r === "[!" || r[0] === "[" && !isNaN(Number(r.slice(1)))) && (t += 1);
		}
		var i = /* @__PURE__ */ on(n);
		e && n.remove(), n = i;
	}
}
function ke(e) {
	if (!e || e.nodeType !== 8) throw w(), ye;
	return e.data;
}
//#endregion
//#region ui/node_modules/svelte/src/internal/client/reactivity/equality.js
function Ae(e) {
	return e === this.v;
}
function je(e, t) {
	return e == e ? e !== t || typeof e == "object" && !!e || typeof e == "function" : t == t;
}
function Me(e) {
	return !je(e, this.v);
}
function Ne(e) {
	throw Error("https://svelte.dev/e/lifecycle_outside_component");
}
//#endregion
//#region ui/node_modules/svelte/src/internal/client/errors.js
function Pe() {
	throw Error("https://svelte.dev/e/async_derived_orphan");
}
function Fe(e, t, n) {
	throw Error("https://svelte.dev/e/each_key_duplicate");
}
function Ie(e) {
	throw Error("https://svelte.dev/e/effect_in_teardown");
}
function Le() {
	throw Error("https://svelte.dev/e/effect_in_unowned_derived");
}
function Re(e) {
	throw Error("https://svelte.dev/e/effect_orphan");
}
function ze() {
	throw Error("https://svelte.dev/e/effect_update_depth_exceeded");
}
function Be(e) {
	throw Error("https://svelte.dev/e/props_invalid_value");
}
function Ve() {
	throw Error("https://svelte.dev/e/state_descriptors_fixed");
}
function A() {
	throw Error("https://svelte.dev/e/state_prototype_fixed");
}
function He() {
	throw Error("https://svelte.dev/e/state_unsafe_mutation");
}
function Ue() {
	throw Error("https://svelte.dev/e/svelte_boundary_reset_onerror");
}
//#endregion
//#region ui/node_modules/svelte/src/internal/client/context.js
var j = null;
function We(e) {
	j = e;
}
function Ge(e, t = !1, n) {
	j = {
		p: j,
		i: !1,
		c: null,
		e: null,
		s: e,
		x: null,
		r: U,
		l: null
	};
}
function Ke(e) {
	var t = j, n = t.e;
	if (n !== null) {
		t.e = null;
		for (var r of n) bn(r);
	}
	return e !== void 0 && (t.x = e), t.i = !0, j = t.p, qe(e);
}
function qe(e = {}) {
	return i(e, le, { value: !0 }), e;
}
function Je() {
	return !0;
}
//#endregion
//#region ui/node_modules/svelte/src/internal/client/dom/task.js
var Ye = [];
function Xe() {
	var e = Ye;
	Ye = [], f(e);
}
function Ze(e) {
	if (Ye.length === 0 && !Tt) {
		var t = Ye;
		queueMicrotask(() => {
			t === Ye && Xe();
		});
	}
	Ye.push(e);
}
function Qe() {
	for (; Ye.length > 0;) Xe();
}
//#endregion
//#region ui/node_modules/svelte/src/internal/client/reactivity/status.js
var $e = ~(v | y | _);
function M(e, t) {
	e.f = e.f & $e | t;
}
function et(e) {
	e.f & 512 || e.deps === null ? M(e, _) : M(e, y);
}
//#endregion
//#region ui/node_modules/svelte/src/internal/client/reactivity/utils.js
function tt(e, t, n) {
	e.f & 2048 ? t.add(e) : e.f & 4096 && n.add(e), M(e, _);
}
//#endregion
//#region ui/node_modules/svelte/src/internal/client/dom/elements/misc.js
function nt(e, t) {
	if (t) {
		let t = document.body;
		e.autofocus = !0, Ze(() => {
			document.activeElement === t && e.focus();
		});
	}
}
function rt(e) {
	T && /* @__PURE__ */ an(e) !== null && cn(e);
}
var it = !1;
function at() {
	it || (it = !0, document.addEventListener("reset", (e) => {
		Promise.resolve().then(() => {
			if (!e.defaultPrevented) for (let t of e.target.elements) t[ge]?.();
		});
	}, { capture: !0 }));
}
//#endregion
//#region ui/node_modules/svelte/src/internal/client/dom/elements/bindings/shared.js
function ot(e) {
	var t = H, n = U;
	Wn(null), Gn(null);
	try {
		return e();
	} finally {
		Wn(t), Gn(n);
	}
}
function st(e, t, n, r = n) {
	e.addEventListener(t, () => ot(n));
	let i = e[ge];
	e[ge] = i ? () => {
		i(), r(!0);
	} : () => r(!0), at();
}
//#endregion
//#region ui/node_modules/svelte/src/internal/client/reactivity/async.js
function ct(e, t, n, r) {
	let i = Je() ? ft : ht;
	var a = e.filter((e) => !e.settled), o = t.map(i);
	if (n.length === 0 && a.length === 0) {
		r(o);
		return;
	}
	var s = U, c = lt(), l = a.length === 1 ? a[0].promise : a.length > 1 ? Promise.all(a.map((e) => e.promise)) : null;
	function u(e) {
		if (!(s.f & 16384)) {
			c();
			try {
				r([...o, ...e]);
			} catch (e) {
				pn(e, s);
			}
			ut();
		}
	}
	var d = dt();
	if (n.length === 0) {
		l.then(() => u([])).finally(d);
		return;
	}
	function f() {
		Promise.all(n.map((e) => /* @__PURE__ */ mt(e))).then(u).catch((e) => pn(e, s)).finally(d);
	}
	l ? l.then(() => {
		c(), f(), ut();
	}) : f();
}
function lt() {
	var e = U, t = H, n = j, r = P;
	return function(i = !0) {
		Gn(e), Wn(t), We(n), i && !(e.f & 16384) && (r?.activate(), r?.apply());
	};
}
function ut(e = !0) {
	Gn(null), Wn(null), We(null), e && P?.deactivate();
}
function dt() {
	var e = U, t = e.b, n = P, r = !!t?.is_rendered();
	return t?.update_pending_count(1, n), n.increment(r, e), () => {
		t?.update_pending_count(-1, n), n.decrement(r, e);
	};
}
/*#__NO_SIDE_EFFECTS__*/
function ft(e) {
	var t = 2 | v;
	return U !== null && (U.f |= ne), {
		ctx: j,
		deps: null,
		effects: null,
		equals: Ae,
		f: t,
		fn: e,
		reactions: null,
		rv: 0,
		v: C,
		wv: 0,
		parent: U,
		ac: null
	};
}
var pt = Symbol("obsolete");
/*#__NO_SIDE_EFFECTS__*/
function mt(e, t, n) {
	let r = U;
	r === null && Pe();
	var i = void 0, a = Ht(C), o = !H, s = /* @__PURE__ */ new Set();
	return Cn(() => {
		var t = U, n = p();
		i = n.promise;
		try {
			Promise.resolve(e()).then(n.resolve, (e) => {
				e !== _e && n.reject(e);
			}).finally(ut);
		} catch (e) {
			n.reject(e), ut();
		}
		var c = P;
		if (o) {
			if (t.f & 32768) var l = dt();
			if (r.b?.is_rendered()) c.async_deriveds.get(t)?.reject(pt);
			else for (let e of s.values()) e.reject(pt);
			s.add(n), c.async_deriveds.set(t, n);
		}
		let u = (e, t = void 0) => {
			l?.(), s.delete(n), t !== pt && (c.activate(), t ? (a.f |= se, Kt(a, t)) : (a.f & 8388608 && (a.f ^= se), Kt(a, e)), c.deactivate());
		};
		n.promise.then(u, (e) => u(null, e || "unknown"));
	}), vn(() => {
		for (let e of s) e.reject(pt);
	}), new Promise((e) => {
		function t(n) {
			function r() {
				n === i ? e(a) : t(i);
			}
			n.then(r, r);
		}
		t(i);
	});
}
/*#__NO_SIDE_EFFECTS__*/
function N(e) {
	let t = /* @__PURE__ */ ft(e);
	return qn(t), t;
}
/*#__NO_SIDE_EFFECTS__*/
function ht(e) {
	let t = /* @__PURE__ */ ft(e);
	return t.equals = Me, t;
}
function gt(e) {
	var t = e.effects;
	if (t !== null) {
		e.effects = null;
		for (var n = 0; n < t.length; n += 1) jn(t[n]);
	}
}
function _t(e) {
	var t, n = U, r = e.parent;
	if (!Vn && r !== null && e.v !== C && r.f & 24576) return Ce(), e.v;
	Gn(r);
	try {
		gt(e), t = ar(e);
	} finally {
		Gn(n);
	}
	return t;
}
function vt(e) {
	var t = _t(e);
	if (!e.equals(t) && (e.wv = nr(), (!P?.is_fork || e.deps === null) && (P === null ? e.v = t : (P.capture(e, t, !0), St?.capture(e, t, !0)), e.deps === null))) {
		M(e, _);
		return;
	}
	Vn || (Ct === null ? et(e) : (_n() || P?.is_fork) && Ct.set(e, t));
}
function yt(e) {
	if (e.effects !== null) for (let t of e.effects) (t.teardown || t.ac) && (t.teardown?.(), t.ac !== null && ot(() => {
		t.ac.abort(_e), t.ac = null;
	}), t.fn !== null && (t.teardown = d), cr(t, 0), kn(t));
}
function bt(e) {
	if (e.effects !== null) for (let t of e.effects) t.teardown && t.fn !== null && lr(t);
}
//#endregion
//#region ui/node_modules/svelte/src/internal/client/reactivity/batch.js
var xt = null, P = null, St = null, Ct = null, wt = null, Tt = !1, Et = !1, Dt = null, Ot = null, kt = 0, At = 1, jt = class e {
	id = At++;
	#e = !1;
	linked = !0;
	#t = null;
	#n = null;
	async_deriveds = /* @__PURE__ */ new Map();
	current = /* @__PURE__ */ new Map();
	previous = /* @__PURE__ */ new Map();
	#r = /* @__PURE__ */ new Set();
	#i = /* @__PURE__ */ new Set();
	#a = 0;
	#o = /* @__PURE__ */ new Map();
	#s = null;
	#c = [];
	#l = [];
	#u = /* @__PURE__ */ new Set();
	#d = /* @__PURE__ */ new Set();
	#f = /* @__PURE__ */ new Map();
	#p = /* @__PURE__ */ new Set();
	is_fork = !1;
	#m = !1;
	constructor() {
		xt === null ? xt = this : (xt.#n = this, this.#t = xt), xt = this;
	}
	#h() {
		if (this.is_fork) return !0;
		for (let n of this.#o.keys()) {
			for (var e = n, t = !1; e.parent !== null;) {
				if (this.#f.has(e)) {
					t = !0;
					break;
				}
				e = e.parent;
			}
			if (!t) return !0;
		}
		return !1;
	}
	skip_effect(e) {
		this.#f.has(e) || this.#f.set(e, {
			d: [],
			m: []
		}), this.#p.delete(e);
	}
	unskip_effect(e, t = (e) => this.schedule(e)) {
		var n = this.#f.get(e);
		if (n) {
			this.#f.delete(e);
			for (var r of n.d) M(r, v), t(r);
			for (r of n.m) M(r, y), t(r);
		}
		this.#p.add(e);
	}
	#g() {
		var e = [];
		for (let i of this.#c) if (!(i.f & 16384 || !(i.f & 6144))) {
			for (var t = i, n = !1; t.parent !== null;) {
				t = t.parent;
				var r = t.f;
				if (r & 96) {
					if (!(r & 1024)) {
						n = !0;
						break;
					}
					t.f ^= _;
				}
			}
			n || e.push(t);
		}
		return this.#c = [], e;
	}
	#_() {
		this.#e = !0;
		for (let e of this.#u) this.#d.delete(e), M(e, v), this.schedule(e);
		for (let e of this.#d) M(e, y), this.schedule(e);
		this.apply();
		for (var t = Dt = [], n = [], r = Ot = []; this.#c.length > 0;) {
			kt++ > 1e3 && (this.#S(), Nt());
			for (let e of this.#g()) try {
				this.#v(e, t, n);
			} catch (t) {
				throw Rt(e), this.#h() || this.discard(), t;
			}
		}
		if (P = null, r.length > 0) {
			var i = e.ensure();
			for (let e of r) i.schedule(e);
		}
		if (Dt = null, Ot = null, this.#h()) {
			this.#x(n), this.#x(t);
			for (let [e, t] of this.#f) Lt(e, t);
			r.length > 0 && P.#_();
			return;
		}
		let a = this.#y();
		if (a) {
			this.#x(n), this.#x(t), a.#b(this);
			return;
		}
		this.#u.clear(), this.#d.clear();
		for (let e of this.#r) e(this);
		this.#r.clear(), St = this, Ft(n), Ft(t), St = null, this.#s?.resolve();
		var o = P;
		if (this.#a === 0 && (this.#c.length === 0 || o !== null) && this.#S(), this.#c.length > 0) {
			if (o !== null) {
				for (let e of this.#c) o.#c.push(e);
				this.#c = [];
			} else o = this;
		}
		o !== null && (Bt.clear(), o.#_());
	}
	#v(e, t, n) {
		e.f ^= _;
		for (var r = e.first; r !== null;) {
			var i = r.f, a = !!(i & 96);
			if (!(a && i & 1024 || i & 8192 || this.#f.has(r)) && r.fn !== null) {
				a ? r.f ^= _ : i & 4 ? t.push(r) : rr(r) && (i & 16 && this.#d.add(r), lr(r));
				var o = r.first;
				if (o !== null) {
					r = o;
					continue;
				}
			}
			for (; r !== null;) {
				var s = r.next;
				if (s !== null) {
					r = s;
					break;
				}
				r = r.parent;
			}
		}
	}
	#y() {
		for (var e = this.#t; e !== null;) {
			if (!e.is_fork) {
				for (let [t, [, n]] of this.current) if (e.current.has(t) && !n) return e;
			}
			e = e.#t;
		}
		return null;
	}
	#b(e) {
		for (let [t, n] of e.current) !this.previous.has(t) && e.previous.has(t) && this.previous.set(t, e.previous.get(t)), this.current.set(t, n);
		for (let [t, n] of e.async_deriveds) {
			let e = this.async_deriveds.get(t);
			e && n.promise.then(e.resolve).catch(e.reject);
		}
		e.async_deriveds.clear(), this.transfer_effects(e.#u, e.#d);
		let t = (e) => {
			var n = e.reactions;
			if (n !== null && !(e.f & 2 && !(e.f & 6144))) for (let e of n) {
				var r = e.f;
				if (r & 2) t(e);
				else {
					var i = e;
					r & 4194320 && !this.async_deriveds.has(i) && (this.#d.delete(i), M(i, v), this.schedule(i));
				}
			}
		};
		for (let e of this.current.keys()) t(e);
		this.oncommit(() => e.discard()), e.#S(), P = this, this.#_();
	}
	#x(e) {
		for (var t = 0; t < e.length; t += 1) tt(e[t], this.#u, this.#d);
	}
	capture(e, t, n = !1) {
		e.v !== C && !this.previous.has(e) && this.previous.set(e, e.v), e.f & 8388608 || (this.current.set(e, [t, n]), Ct?.set(e, t)), this.is_fork || (e.v = t);
	}
	activate() {
		P = this;
	}
	deactivate() {
		P = null, Ct = null;
	}
	flush() {
		try {
			Et = !0, P = this, this.#_();
		} finally {
			kt = 0, wt = null, Dt = null, Ot = null, Et = !1, P = null, Ct = null, Bt.clear();
		}
	}
	discard() {
		for (let e of this.#i) e(this);
		this.#i.clear();
		for (let e of this.async_deriveds.values()) e.reject(pt);
		this.#S(), this.#s?.resolve();
	}
	register_created_effect(e) {
		this.#l.push(e);
	}
	increment(e, t) {
		if (this.#a += 1, e) {
			let e = this.#o.get(t) ?? 0;
			this.#o.set(t, e + 1);
		}
	}
	decrement(e, t) {
		if (--this.#a, e) {
			let e = this.#o.get(t) ?? 0;
			e === 1 ? this.#o.delete(t) : this.#o.set(t, e - 1);
		}
		this.#m || (this.#m = !0, Ze(() => {
			this.#m = !1, this.linked && this.flush();
		}));
	}
	transfer_effects(e, t) {
		for (let t of e) this.#u.add(t);
		for (let e of t) this.#d.add(e);
		e.clear(), t.clear();
	}
	oncommit(e) {
		this.#r.add(e);
	}
	ondiscard(e) {
		this.#i.add(e);
	}
	settled() {
		return (this.#s ??= p()).promise;
	}
	static ensure() {
		if (P === null) {
			let t = P = new e();
			!Et && !Tt && Ze(() => {
				t.#e || t.flush();
			});
		}
		return P;
	}
	apply() {
		Ct = null;
	}
	schedule(e) {
		if (wt = e, e.b?.is_pending && e.f & 16777228 && !(e.f & 32768)) {
			e.b.defer_effect(e);
			return;
		}
		this.#c.push(e);
	}
	#S() {
		if (this.linked) {
			var e = this.#t, t = this.#n;
			e === null || (e.#n = t), t === null ? xt = e : t.#t = e, this.linked = !1;
		}
	}
};
function Mt(e) {
	var t = Tt;
	Tt = !0;
	try {
		var n;
		for (e && (P !== null && !P.is_fork && P.flush(), n = e());;) {
			if (Qe(), P === null) return n;
			P.flush();
		}
	} finally {
		Tt = t;
	}
}
function Nt() {
	try {
		ze();
	} catch (e) {
		pn(e, wt);
	}
}
var Pt = null;
function Ft(e) {
	var t = e.length;
	if (t !== 0) {
		for (var n = 0; n < t;) {
			var r = e[n++];
			if (!(r.f & 24576) && rr(r) && (Pt = /* @__PURE__ */ new Set(), lr(r), r.deps === null && r.first === null && r.nodes === null && r.teardown === null && r.ac === null && Nn(r), Pt?.size > 0)) {
				Bt.clear();
				for (let e of Pt) {
					if (e.f & 24576) continue;
					let t = [e], n = e.parent;
					for (; n !== null;) Pt.has(n) && (Pt.delete(n), t.push(n)), n = n.parent;
					for (let e = t.length - 1; e >= 0; e--) {
						let n = t[e];
						n.f & 24576 || lr(n);
					}
				}
				Pt.clear();
			}
		}
		Pt = null;
	}
}
function It(e) {
	P.schedule(e);
}
function Lt(e, t) {
	if (!(e.f & 32 && e.f & 1024)) {
		e.f & 2048 ? t.d.push(e) : e.f & 4096 && t.m.push(e), M(e, _);
		for (var n = e.first; n !== null;) Lt(n, t), n = n.next;
	}
}
function Rt(e) {
	M(e, _);
	for (var t = e.first; t !== null;) Rt(t), t = t.next;
}
//#endregion
//#region ui/node_modules/svelte/src/internal/client/reactivity/sources.js
var zt = /* @__PURE__ */ new Set(), Bt = /* @__PURE__ */ new Map(), Vt = !1;
function Ht(e, t) {
	return {
		f: 0,
		v: e,
		reactions: null,
		equals: Ae,
		rv: 0,
		wv: 0
	};
}
/*#__NO_SIDE_EFFECTS__*/
function F(e, t) {
	let n = Ht(e, t);
	return qn(n), n;
}
/*#__NO_SIDE_EFFECTS__*/
function Ut(e, t = !1, n = !0) {
	let r = Ht(e);
	return t || (r.equals = Me), r;
}
function I(e, t, n = !1) {
	return H !== null && (!Un || H.f & 131072) && Je() && H.f & 4325394 && (Kn === null || !Kn.has(e)) && He(), Kt(e, n ? L(t) : t, Ot);
}
var Wt = null, Gt = 0;
function Kt(e, t, n = null) {
	if (!e.equals(t)) {
		Vn ? Bt.set(e, t) : Bt.has(e) || Bt.set(e, e.v);
		var r = jt.ensure();
		if (r.capture(e, t), e.f & 2) {
			let t = e;
			e.f & 2048 && _t(t), Ct === null && et(t);
		}
		e.wv = nr(), Wt = null, Gt = 0, Yt(e, v, n), Wt = null, Je() && U !== null && U.f & 1024 && !(U.f & 96) && (Xn === null ? Zn([e]) : Xn.push(e)), !r.is_fork && zt.size > 0 && !Vt && qt();
	}
	return t;
}
function qt() {
	Vt = !1;
	for (let e of zt) {
		e.f & 1024 && M(e, y);
		let t;
		try {
			t = rr(e);
		} catch {
			t = !0;
		}
		t && lr(e);
	}
	zt.clear();
}
function Jt(e) {
	I(e, e.v + 1);
}
function Yt(e, t, n) {
	var r = e.reactions;
	if (r !== null) {
		var i = Je(), a = r.length;
		if (Gt += a, Gt > 1e5 && Wt === null && (Wt = /* @__PURE__ */ new Set()), Wt !== null) {
			if (Wt.has(e)) return;
			Wt.add(e);
		}
		for (var o = 0; o < a; o++) {
			var s = r[o], c = s.f;
			if (i || s !== U) {
				var l = (c & v) === 0;
				if (l && M(s, t), c & 131072) zt.add(s);
				else if (c & 2) {
					var u = s;
					Ct?.delete(u), Yt(u, y, n);
				} else if (l) {
					var d = s;
					c & 16 && Pt !== null && Pt.add(d), n === null ? It(d) : n.push(d);
				}
			}
		}
	}
}
function L(t) {
	if (typeof t != "object" || !t || ce in t || le in t) return t;
	let n = l(t);
	if (n !== s && n !== c) return t;
	var r = /* @__PURE__ */ new Map(), i = e(t), o = /* @__PURE__ */ F(0), u = null, d = er, f = (e) => {
		if (er === d) return e();
		var t = H, n = er;
		Wn(null), tr(d);
		var r = e();
		return Wn(t), tr(n), r;
	};
	return i && r.set("length", /* @__PURE__ */ F(t.length, u)), new Proxy(t, {
		defineProperty(e, t, n) {
			(!("value" in n) || n.configurable === !1 || n.enumerable === !1 || n.writable === !1) && Ve();
			var i = r.get(t);
			return i === void 0 ? f(() => {
				var e = /* @__PURE__ */ F(n.value, u);
				return r.set(t, e), e;
			}) : I(i, n.value, !0), !0;
		},
		deleteProperty(e, t) {
			var n = r.get(t);
			if (n === void 0) {
				if (t in e) {
					let e = f(() => /* @__PURE__ */ F(C, u));
					r.set(t, e), Jt(o);
				}
			} else I(n, C), Jt(o);
			return !0;
		},
		get(e, n, i) {
			if (n === ce) return t;
			var o = r.get(n), s = n in e;
			if (o === void 0 && (!s || a(e, n)?.writable) && (o = f(() => /* @__PURE__ */ F(L(s ? e[n] : C), u)), r.set(n, o)), o !== void 0) {
				var c = W(o);
				return c === C ? void 0 : c;
			}
			return Reflect.get(e, n, i);
		},
		getOwnPropertyDescriptor(e, t) {
			this.has?.(e, t);
			var n = Reflect.getOwnPropertyDescriptor(e, t), i = r.get(t);
			if (i !== void 0) {
				var a = W(i);
				if (a === C) return;
				if (n && "value" in n) n.value = a;
				else return {
					enumerable: !0,
					configurable: !0,
					value: a,
					writable: !0
				};
			}
			return n;
		},
		has(e, t) {
			if (t === ce) return !0;
			var n = r.get(t), i = n !== void 0 && n.v !== C || Reflect.has(e, t);
			return (n !== void 0 || U !== null && (!i || a(e, t)?.writable)) && (n === void 0 && (n = f(() => /* @__PURE__ */ F(i ? L(e[t]) : C, u)), r.set(t, n)), W(n) === C) ? !1 : i;
		},
		set(e, t, n, s) {
			var c = r.get(t), l = t in e;
			if (i && t === "length") for (var d = n; d < c.v; d += 1) {
				var p = r.get(d + "");
				p === void 0 ? d in e && (p = f(() => /* @__PURE__ */ F(C, u)), r.set(d + "", p)) : I(p, C);
			}
			if (c === void 0) (!l || a(e, t)?.writable) && (c = f(() => /* @__PURE__ */ F(void 0, u)), I(c, L(n)), r.set(t, c));
			else {
				l = c.v !== C;
				var m = f(() => L(n));
				I(c, m);
			}
			var h = Reflect.getOwnPropertyDescriptor(e, t);
			if (h?.set && h.set.call(s, n), !l) {
				if (i && typeof t == "string") {
					var g = r.get("length"), _ = Number(t);
					Number.isInteger(_) && _ >= g.v && I(g, _ + 1);
				}
				Jt(o);
			}
			return !0;
		},
		ownKeys(e) {
			W(o);
			var t = Reflect.ownKeys(e).filter((e) => {
				var t = r.get(e);
				return t === void 0 || t.v !== C;
			});
			for (var [n, i] of r) i.v !== C && !(n in e) && t.push(n);
			return t;
		},
		setPrototypeOf() {
			A();
		}
	});
}
function Xt(e) {
	try {
		if (typeof e == "object" && e && ce in e) return e[ce];
	} catch {}
	return e;
}
function Zt(e, t) {
	return Object.is(Xt(e), Xt(t));
}
var Qt, $t, en, tn;
function nn() {
	if (Qt === void 0) {
		Qt = window, $t = /Firefox/.test(navigator.userAgent);
		var e = Element.prototype, t = Node.prototype, n = Text.prototype;
		en = a(t, "firstChild").get, tn = a(t, "nextSibling").get, u(e) && (e[pe] = void 0, e[fe] = null, e[me] = void 0, e.__e = void 0), u(n) && (n[he] = void 0);
	}
}
function rn(e = "") {
	return document.createTextNode(e);
}
/*@__NO_SIDE_EFFECTS__*/
function an(e) {
	return en.call(e);
}
/*@__NO_SIDE_EFFECTS__*/
function on(e) {
	return tn.call(e);
}
function R(e, t) {
	if (!T) return /* @__PURE__ */ an(e);
	var n = /* @__PURE__ */ an(E);
	if (n === null) n = E.appendChild(rn());
	else if (t && n.nodeType !== 3) {
		var r = rn();
		return n?.before(r), De(r), r;
	}
	return t && dn(n), De(n), n;
}
function sn(e, t = !1) {
	if (!T) {
		var n = /* @__PURE__ */ an(e);
		return n instanceof Comment && n.data === "" ? /* @__PURE__ */ on(n) : n;
	}
	if (t) {
		if (E?.nodeType !== 3) {
			var r = rn();
			return E?.before(r), De(r), r;
		}
		dn(E);
	}
	return E;
}
function z(e, t = !1) {
	if (!T) return /* @__PURE__ */ an(e);
	var n = R(e, t);
	return O(e), n;
}
function B(e, t = 1, n = !1) {
	let r = T ? E : e;
	for (var i; t--;) i = r, r = /* @__PURE__ */ on(r);
	if (!T) return r;
	if (n) {
		if (r?.nodeType !== 3) {
			var a = rn();
			return r === null ? i?.after(a) : r.before(a), De(a), a;
		}
		dn(r);
	}
	return De(r), r;
}
function cn(e) {
	e.textContent = "";
}
function ln() {
	return !1;
}
function un(e, t, n) {
	return t == null || t === "http://www.w3.org/1999/xhtml" ? n ? document.createElement(e, { is: n }) : document.createElement(e) : n ? document.createElementNS(t, e, { is: n }) : document.createElementNS(t, e);
}
function dn(e) {
	if (e.nodeValue.length < 65536) return;
	let t = e.nextSibling;
	for (; t !== null && t.nodeType === 3;) t.remove(), e.nodeValue += t.nodeValue, t = e.nextSibling;
}
function fn(e) {
	var t = U;
	if (t === null) return H.f |= se, e;
	if (!(t.f & 32768) && !(t.f & 4)) throw e;
	pn(e, t);
}
function pn(e, t) {
	if (!(t !== null && t.f & 16384)) {
		for (; t !== null;) {
			if (t.f & 128 && !(t.f & 33570816)) {
				if (!(t.f & 32768)) throw e;
				try {
					t.b.error(e);
					return;
				} catch (t) {
					e = t;
				}
			}
			t = t.parent;
		}
		throw e;
	}
}
//#endregion
//#region ui/node_modules/svelte/src/internal/client/reactivity/effects.js
function mn(e) {
	U === null && (H === null && Re(e), Le()), Vn && Ie(e);
}
function hn(e, t) {
	var n = t.last;
	n === null ? t.last = t.first = e : (n.next = e, e.prev = n, t.last = e);
}
function gn(e, t) {
	var n = U;
	n !== null && n.f & 8192 && (e |= b);
	var r = {
		ctx: j,
		deps: null,
		nodes: null,
		f: e | v | 512,
		first: null,
		fn: t,
		last: null,
		next: null,
		parent: n,
		b: n && n.b,
		prev: null,
		teardown: null,
		wv: 0,
		ac: null
	};
	P?.register_created_effect(r);
	var i = r;
	if (e & 4) Dt === null ? jt.ensure().schedule(r) : Dt.push(r);
	else if (t !== null) {
		try {
			lr(r);
		} catch (e) {
			throw jn(r), e;
		}
		i.deps === null && i.teardown === null && i.nodes === null && i.first === i.last && !(i.f & 524288) && (i = i.first, e & 16 && e & 65536 && i !== null && (i.f |= S));
	}
	if (i !== null && (i.parent = n, n !== null && hn(i, n), H !== null && H.f & 2 && !(e & 64))) {
		var a = H;
		(a.effects ??= []).push(i);
	}
	return r;
}
function _n() {
	return H !== null && !Un;
}
function vn(e) {
	let t = gn(8, null);
	return M(t, _), t.teardown = e, t;
}
function yn(e) {
	mn("$effect");
	var t = U.f;
	if (!H && t & 32 && j !== null && !j.i) {
		var n = j;
		(n.e ??= []).push(e);
	} else return bn(e);
}
function bn(e) {
	return gn(4 | re, e);
}
function xn(e) {
	jt.ensure();
	let t = gn(64 | ne, e);
	return (e = {}) => new Promise((n) => {
		e.outro ? Pn(t, () => {
			jn(t), n(void 0);
		}) : (jn(t), n(void 0));
	});
}
function Sn(e) {
	return gn(4, e);
}
function Cn(e) {
	return gn(oe | ne, e);
}
function wn(e, t = 0) {
	return gn(8 | t, e);
}
function V(e, t = [], n = [], r = []) {
	ct(r, t, n, (t) => {
		gn(8, () => {
			e(...t.map(W));
		});
	});
}
function Tn(e, t = 0) {
	return gn(16 | t, e);
}
function En(e, t = 0) {
	return gn(g | t, e);
}
function Dn(e) {
	return gn(32 | ne, e);
}
function On(e) {
	var t = e.teardown;
	if (t !== null) {
		let n = Vn, r = H;
		Hn(!0), Wn(null);
		try {
			t.call(null);
		} catch (t) {
			pn(t, e.parent);
		} finally {
			Hn(n), Wn(r);
		}
	}
}
function kn(e, t = !1) {
	var n = e.first;
	for (e.first = e.last = null; n !== null;) {
		let e = n.ac;
		e !== null && ot(() => {
			e.abort(_e);
		});
		var r = n.next;
		n.f & 64 ? n.parent = null : jn(n, t), n = r;
	}
}
function An(e) {
	for (var t = e.first; t !== null;) {
		var n = t.next;
		t.f & 32 || jn(t), t = n;
	}
}
function jn(e, t = !0) {
	var n = !1;
	(t || e.f & 262144) && e.nodes !== null && e.nodes.end !== null && (Mn(e.nodes.start, e.nodes.end), n = !0), e.f |= te, kn(e, t && !n), cr(e, 0);
	var r = e.nodes && e.nodes.t;
	if (r !== null) for (let e of r) e.stop();
	On(e), e.f ^= te, e.f |= x;
	var i = e.parent;
	i !== null && i.first !== null && Nn(e), e.next = e.prev = e.teardown = e.ctx = e.deps = e.fn = e.nodes = e.ac = e.b = null;
}
function Mn(e, t) {
	for (; e !== null;) {
		var n = e === t ? null : /* @__PURE__ */ on(e);
		e.remove(), e = n;
	}
}
function Nn(e) {
	var t = e.parent, n = e.prev, r = e.next;
	n !== null && (n.next = r), r !== null && (r.prev = n), t !== null && (t.first === e && (t.first = r), t.last === e && (t.last = n));
}
function Pn(e, t, n = !0) {
	var r = [];
	e.f |= 256, Fn(e, r, !0);
	var i = () => {
		n && jn(e), t && t();
	}, a = r.length;
	if (a > 0) {
		var o = () => --a || i();
		for (var s of r) s.out(o);
	} else i();
}
function Fn(e, t, n) {
	if (!(e.f & 8192)) {
		e.f ^= b;
		var r = e.nodes && e.nodes.t;
		if (r !== null) for (let e of r) (e.is_global || n) && t.push(e);
		for (var i = e.first; i !== null;) {
			var a = i.next;
			if (!(i.f & 64)) {
				var o = !!(i.f & 65536) || !!(i.f & 32) && !!(e.f & 16);
				Fn(i, t, o ? n : !1);
			}
			i = a;
		}
	}
}
function In(e) {
	e.f &= -257, Ln(e, !0);
}
function Ln(e, t) {
	if (!(e.f & 256) && e.f & 8192) {
		e.f ^= b, e.f & 1024 || (M(e, v), jt.ensure().schedule(e));
		for (var n = e.first; n !== null;) {
			var r = n.next, i = !!(n.f & 65536) || !!(n.f & 32);
			Ln(n, i ? t : !1), n = r;
		}
		var a = e.nodes && e.nodes.t;
		if (a !== null) for (let e of a) (e.is_global || t) && e.in();
	}
}
function Rn(e, t) {
	if (e.nodes) for (var n = e.nodes.start, r = e.nodes.end; n !== null;) {
		var i = n === r ? null : /* @__PURE__ */ on(n);
		t.append(n), n = i;
	}
}
//#endregion
//#region ui/node_modules/svelte/src/internal/client/legacy.js
var zn = null, Bn = !1, Vn = !1;
function Hn(e) {
	Vn = e;
}
var H = null, Un = !1;
function Wn(e) {
	H = e;
}
var U = null;
function Gn(e) {
	U = e;
}
var Kn = null;
function qn(e) {
	H !== null && (H.f & 2097152 || H.f & 2) && (Kn ??= /* @__PURE__ */ new Set()).add(e);
}
var Jn = null, Yn = 0, Xn = null;
function Zn(e) {
	Xn = e;
}
var Qn = 1, $n = 0, er = $n;
function tr(e) {
	er = e;
}
function nr() {
	return ++Qn;
}
function rr(e) {
	var t = e.f;
	if (t & 2048) return !0;
	if (t & 4096) {
		for (var n = e.deps, r = n.length, i = 0; i < r; i++) {
			var a = n[i];
			if (rr(a) && vt(a), a.wv > e.wv) return !0;
		}
		t & 512 && Ct === null && M(e, _);
	}
	return !1;
}
function ir(e, t, n = !0) {
	var r = e.reactions;
	if (r !== null && !(Kn !== null && Kn.has(e))) for (var i = 0; i < r.length; i++) {
		var a = r[i];
		a.f & 2 ? ir(a, t, !1) : t === a && (n ? M(a, v) : a.f & 1024 && M(a, y), It(a));
	}
}
function ar(e) {
	var t = Jn, n = Yn, r = Xn, i = H, a = Kn, o = j, s = Un, c = er, l = e.f;
	Jn = null, Yn = 0, Xn = null, H = l & 96 ? null : e, Kn = null, We(e.ctx), Un = !1, er = ++$n, e.ac !== null && (ot(() => {
		e.ac.abort(_e);
	}), e.ac = null);
	try {
		e.f |= ae;
		var u = e.fn, d = u();
		e.f |= ee;
		var f = or(e);
		if (Je() && Xn !== null && !Un && f !== null && !(e.f & 6146)) for (var p = 0; p < Xn.length; p++) ir(Xn[p], e);
		if (i !== null && i !== e) {
			if ($n++, i.deps !== null) for (let e = 0; e < n; e += 1) i.deps[e].rv = $n;
			if (t !== null) for (let e of t) e.rv = $n;
			Xn !== null && (r === null ? r = Xn : r.push(...Xn));
		}
		return e.f & 8388608 && (e.f ^= se), d;
	} catch (t) {
		return or(e), fn(t);
	} finally {
		e.f ^= ae, Jn = t, Yn = n, Xn = r, H = i, Kn = a, We(o), Un = s, er = c;
	}
}
function or(e) {
	var t = e.deps, n = P?.is_fork;
	if (Jn !== null) {
		var r;
		if (n || cr(e, Yn), t !== null && Yn > 0) for (t.length = Yn + Jn.length, r = 0; r < Jn.length; r++) t[Yn + r] = Jn[r];
		else e.deps = t = Jn;
		if (_n() && e.f & 512) for (r = Yn; r < t.length; r++) (t[r].reactions ??= []).push(e);
	} else !n && t !== null && Yn < t.length && (cr(e, Yn), t.length = Yn);
	return t;
}
function sr(e, r) {
	let i = r.reactions;
	if (i !== null) {
		var a = t.call(i, e);
		if (a !== -1) {
			var o = i.length - 1;
			o === 0 ? i = r.reactions = null : (i[a] = i[o], i.pop());
		}
	}
	if (i === null && r.f & 2 && (Jn === null || !n.call(Jn, r))) {
		var s = r;
		s.f & 512 && (s.f ^= 512), s.v !== C && et(s), s.ac !== null && ot(() => {
			s.ac.abort(_e), s.ac = null, M(s, v);
		}), yt(s), cr(s, 0);
	}
}
function cr(e, t) {
	var n = e.deps;
	if (n !== null) for (var r = t; r < n.length; r++) sr(e, n[r]);
}
function lr(e) {
	var t = e.f;
	if (!(t & 16384)) {
		M(e, _);
		var n = U, r = Bn;
		U = e, Bn = !(t & 96);
		try {
			t & 16777232 ? An(e) : kn(e), On(e);
			var i = ar(e);
			e.teardown = typeof i == "function" ? i : null, e.wv = Qn;
		} finally {
			Bn = r, U = n;
		}
	}
}
async function ur() {
	await Promise.resolve(), Mt();
}
function W(e) {
	var t = !!(e.f & 2);
	if (zn?.add(e), H !== null && !Un && !(U !== null && U.f & 16384) && (Kn === null || !Kn.has(e))) {
		var r = H.deps;
		if (H.f & 2097152) e.rv < $n && (e.rv = $n, Jn === null && r !== null && r[Yn] === e ? Yn++ : Jn === null ? Jn = [e] : Jn.push(e));
		else {
			H.deps ??= [], n.call(H.deps, e) || H.deps.push(e);
			var i = e.reactions;
			i === null ? e.reactions = [H] : n.call(i, H) || i.push(H);
		}
	}
	if (Vn && Bt.has(e)) return Bt.get(e);
	if (t) {
		var a = e;
		if (Vn) {
			var o = a.v;
			return (!(a.f & 1024) && a.reactions !== null || fr(a)) && (o = _t(a)), Bt.set(a, o), o;
		}
		var s = !(a.f & 512) && !Un && H !== null && (Bn || !!(H.f & 512)), c = (a.f & ee) === 0;
		rr(a) && (s && (a.f |= 512), vt(a)), s && !c && (bt(a), dr(a));
	}
	if (Ct?.has(e)) return Ct.get(e);
	if (e.f & 8388608) throw e.v;
	return e.v;
}
function dr(e) {
	if (e.f |= 512, e.deps !== null) for (let t of e.deps) (t.reactions ??= []).push(e), t.f & 2 && !(t.f & 512) && (bt(t), dr(t));
}
function fr(e) {
	if (e.v === C) return !0;
	if (e.deps === null) return !1;
	for (let t of e.deps) if (Bt.has(t) || t.f & 2 && fr(t)) return !0;
	return !1;
}
function G(e) {
	var t = Un;
	try {
		return Un = !0, e();
	} finally {
		Un = t;
	}
}
function pr(e) {
	if (!(typeof e != "object" || !e || e instanceof EventTarget)) {
		if (ce in e) mr(e);
		else if (!Array.isArray(e)) for (let t in e) {
			let n = e[t];
			typeof n == "object" && n && ce in n && mr(n);
		}
	}
}
function mr(e, t = /* @__PURE__ */ new Set()) {
	if (typeof e == "object" && e && !(e instanceof EventTarget) && !t.has(e)) {
		t.add(e), e instanceof Date && e.getTime();
		for (let n in e) try {
			mr(e[n], t);
		} catch {}
		let n = l(e);
		if (n !== Object.prototype && n !== Array.prototype && n !== Map.prototype && n !== Set.prototype && n !== Date.prototype) {
			let t = o(n);
			for (let n in t) {
				let r = t[n].get;
				if (r) try {
					r.call(e);
				} catch {}
			}
		}
	}
}
function hr(e) {
	return e.endsWith("capture") && e !== "gotpointercapture" && e !== "lostpointercapture";
}
var gr = [
	"beforeinput",
	"click",
	"change",
	"dblclick",
	"contextmenu",
	"focusin",
	"focusout",
	"input",
	"keydown",
	"keyup",
	"mousedown",
	"mousemove",
	"mouseout",
	"mouseover",
	"mouseup",
	"pointerdown",
	"pointermove",
	"pointerout",
	"pointerover",
	"pointerup",
	"touchend",
	"touchmove",
	"touchstart"
];
function _r(e) {
	return gr.includes(e);
}
var vr = /* @__PURE__ */ "allowfullscreen.async.autofocus.autoplay.checked.controls.default.disabled.formnovalidate.indeterminate.inert.ismap.loop.multiple.muted.nomodule.novalidate.open.playsinline.readonly.required.reversed.seamless.selected.webkitdirectory.defer.disablepictureinpicture.disableremoteplayback".split("."), yr = {
	formnovalidate: "formNoValidate",
	ismap: "isMap",
	nomodule: "noModule",
	playsinline: "playsInline",
	readonly: "readOnly",
	defaultvalue: "defaultValue",
	defaultchecked: "defaultChecked",
	srcobject: "srcObject",
	novalidate: "noValidate",
	allowfullscreen: "allowFullscreen",
	disablepictureinpicture: "disablePictureInPicture",
	disableremoteplayback: "disableRemotePlayback"
};
function br(e) {
	return e = e.toLowerCase(), yr[e] ?? e;
}
[...vr];
var xr = ["touchstart", "touchmove"];
function Sr(e) {
	return xr.includes(e);
}
//#endregion
//#region ui/node_modules/svelte/src/internal/client/dev/css.js
var Cr = Symbol("events"), wr = /* @__PURE__ */ new Set(), Tr = /* @__PURE__ */ new Set();
function Er(e, t, n, r = {}) {
	function i(e) {
		if (r.capture || jr.call(t, e), !e.cancelBubble) return ot(() => n?.call(this, e));
	}
	return e.startsWith("pointer") || e.startsWith("touch") || e === "wheel" ? (i.__removed = !1, Ze(() => {
		i.__removed || t.addEventListener(e, i, r);
	})) : t.addEventListener(e, i, r), i;
}
function Dr(e, t, n, r, i) {
	var a = {
		capture: r,
		passive: i
	}, o = Er(e, t, n, a);
	(t === document.body || t === window || t === document || t instanceof HTMLMediaElement) && vn(() => {
		o.__removed = !0, t.removeEventListener(e, o, a);
	});
}
function K(e, t, n) {
	(t[Cr] ??= {})[e] = n;
}
function Or(e) {
	for (var t = 0; t < e.length; t++) wr.add(e[t]);
	for (var n of Tr) n(e);
}
var kr = null, Ar = !1;
function jr(e) {
	var t = this, n = t.ownerDocument, r = e.type, a = e.composedPath?.() || [], o = a[0] || e.target;
	kr = e, Ar || (Ar = !0, setTimeout(() => {
		Ar = !1, kr = null;
	}));
	var s = 0, c = kr === e && e[Cr];
	if (c) {
		var l = a.indexOf(c);
		if (l !== -1 && (t === document || t === window)) {
			e[Cr] = t;
			return;
		}
		var u = a.indexOf(t);
		if (u === -1) return;
		l <= u && (s = l);
	}
	if (o = a[s] || e.target, o !== t) {
		i(e, "currentTarget", {
			configurable: !0,
			get() {
				return o || n;
			}
		});
		var d = H, f = U;
		Wn(null), Gn(null);
		try {
			for (var p, m = []; o !== null && o !== t;) {
				try {
					var h = o[Cr]?.[r];
					h != null && (!o.disabled || e.target === o) && h.call(o, e);
				} catch (e) {
					p ? m.push(e) : p = e;
				}
				if (e.cancelBubble) break;
				s++, o = s < a.length ? a[s] : null;
			}
			if (p) {
				for (let e of m) queueMicrotask(() => {
					throw e;
				});
				throw p;
			}
		} finally {
			e[Cr] = t, delete e.currentTarget, Wn(d), Gn(f);
		}
	}
}
//#endregion
//#region ui/node_modules/svelte/src/internal/client/dom/reconciler.js
var Mr = globalThis?.window?.trustedTypes && /* @__PURE__ */ globalThis.window.trustedTypes.createPolicy("svelte-trusted-html", { createHTML: (e) => e });
function Nr(e) {
	return Mr?.createHTML(e) ?? e;
}
function Pr(e) {
	var t = un("template");
	return t.innerHTML = Nr(e.replaceAll("<!>", "<!---->")), t.content;
}
//#endregion
//#region ui/node_modules/svelte/src/internal/client/dom/template.js
function Fr(e, t) {
	var n = U;
	n.nodes === null && (n.nodes = {
		start: e,
		end: t,
		a: null,
		t: null
	});
}
/*#__NO_SIDE_EFFECTS__*/
function q(e, t) {
	var n = !!(t & 1), r = !!(t & 2), i, a = !e.startsWith("<!>");
	return () => {
		if (T) return Fr(E, null), E;
		i === void 0 && (i = Pr(a ? e : "<!>" + e), n || (i = /* @__PURE__ */ an(i)));
		var t = r || $t ? document.importNode(i, !0) : i.cloneNode(!0);
		if (n) {
			var o = /* @__PURE__ */ an(t), s = t.lastChild;
			Fr(o, s);
		} else Fr(t, t);
		return t;
	};
}
function Ir() {
	if (T) return Fr(E, null), E;
	var e = document.createDocumentFragment(), t = document.createComment(""), n = rn();
	return e.append(t, n), Fr(t, n), e;
}
function J(e, t) {
	if (T) {
		var n = U;
		(!(n.f & 32768) || n.nodes.end === null) && (n.nodes.end = E), D();
		return;
	}
	e !== null && e.before(t);
}
//#endregion
//#region ui/node_modules/svelte/src/reactivity/create-subscriber.js
function Lr(e) {
	let t = 0, n = Ht(0), r;
	return () => {
		_n() && (W(n), wn(() => (t === 0 && (r = G(() => e(() => Jt(n)))), t += 1, () => {
			Ze(() => {
				--t, t === 0 && (r?.(), r = void 0, Jt(n));
			});
		})));
	};
}
//#endregion
//#region ui/node_modules/svelte/src/internal/client/dom/blocks/boundary.js
var Rr = S | ne;
function zr(e, t, n, r) {
	new Br(e, t, n, r);
}
var Br = class {
	parent;
	is_pending = !1;
	transform_error;
	#e;
	#t = T ? E : null;
	#n;
	#r;
	#i;
	#a = null;
	#o = null;
	#s = null;
	#c = null;
	#l = 0;
	#u = 0;
	#d = !1;
	#f = /* @__PURE__ */ new Set();
	#p = /* @__PURE__ */ new Set();
	#m = null;
	#h = Lr(() => (this.#m = Ht(this.#l), () => {
		this.#m = null;
	}));
	constructor(e, t, n, r) {
		this.#e = e, this.#n = t, this.#r = (e) => {
			var t = U;
			t.b = this, t.f |= 128, n(e);
		}, this.parent = U.b, this.transform_error = r ?? this.parent?.transform_error ?? ((e) => e), this.#i = Tn(() => {
			if (T) {
				let e = this.#t;
				D();
				let t = e.data === "[!";
				if (e.data.startsWith("[?")) {
					let t = JSON.parse(e.data.slice(2));
					this.#_(t);
				} else t ? this.#y() : this.#g();
			} else this.#b();
		}, Rr), T && (this.#e = E);
	}
	#g() {
		try {
			this.#a = Dn(() => this.#r(this.#e));
		} catch (e) {
			this.error(e);
		}
	}
	#_(e) {
		let t = this.#n.failed, { reset: n, invoke_onerror: r } = this.#v(e);
		Ze(r), t && (this.#s = Dn(() => {
			t(this.#e, () => e, () => n);
		}));
	}
	#v(e) {
		var t = !1, n = !1;
		let r = () => {
			if (t) {
				Te();
				return;
			}
			t = !0, n && Ue(), this.#s !== null && Pn(this.#s, () => {
				this.#s = null;
			}), this.#S(() => {
				this.#b();
			});
		};
		return {
			reset: r,
			invoke_onerror: () => {
				try {
					n = !0, this.#n.onerror?.(e, r), n = !1;
				} catch (e) {
					pn(e, this.#i && this.#i.parent);
				}
			}
		};
	}
	#y() {
		let e = this.#n.pending;
		e && (this.is_pending = !0, this.#o = Dn(() => e(this.#e)), Ze(() => {
			var e = this.#c = document.createDocumentFragment(), t = rn(), n = !1;
			if (e.append(t), this.#a = this.#S(() => {
				try {
					return Dn(() => this.#r(t));
				} catch (e) {
					try {
						this.error(e), n = !0;
					} catch (e) {
						pn(e, this.#i.parent);
					}
					return null;
				}
			}), this.#a === null) {
				this.#c = null, n && this.#x(P);
				return;
			}
			this.#u === 0 && (this.#e.before(e), this.#c = null, Pn(this.#o, () => {
				this.#o = null;
			}), this.#x(P));
		}));
	}
	#b() {
		try {
			if (this.is_pending = this.has_pending_snippet(), this.#u = 0, this.#l = 0, this.#a = Dn(() => {
				this.#r(this.#e);
			}), this.#u > 0) {
				var e = this.#c = document.createDocumentFragment();
				Rn(this.#a, e);
				let t = this.#n.pending;
				this.#o = Dn(() => t(this.#e));
			} else this.#x(P);
		} catch (e) {
			this.error(e);
		}
	}
	#x(e) {
		this.is_pending = !1, e.transfer_effects(this.#f, this.#p);
	}
	defer_effect(e) {
		tt(e, this.#f, this.#p);
	}
	is_rendered() {
		return !this.is_pending && (!this.parent || this.parent.is_rendered());
	}
	has_pending_snippet() {
		return !!this.#n.pending;
	}
	#S(e) {
		var t = U, n = H, r = j;
		Gn(this.#i), Wn(this.#i), We(this.#i.ctx);
		try {
			return jt.ensure(), e();
		} finally {
			Gn(t), Wn(n), We(r);
		}
	}
	#C(e, t) {
		if (!this.has_pending_snippet()) {
			this.parent && this.parent.#C(e, t);
			return;
		}
		this.#u += e, this.#u === 0 && (this.#x(t), this.#o && Pn(this.#o, () => {
			this.#o = null;
		}), this.#c &&= (this.#e.before(this.#c), null));
	}
	update_pending_count(e, t) {
		this.#C(e, t), this.#l += e, !(!this.#m || this.#d) && (this.#d = !0, Ze(() => {
			this.#d = !1, this.#m && Kt(this.#m, this.#l);
		}));
	}
	get_effect_pending() {
		return this.#h(), W(this.#m);
	}
	error(e) {
		if (!this.#n.onerror && !this.#n.failed) throw e;
		P?.is_fork ? (this.#a && P.skip_effect(this.#a), this.#o && P.skip_effect(this.#o), this.#s && P.skip_effect(this.#s), P.oncommit(() => {
			this.#w(e);
		})) : this.#w(e);
	}
	#w(e) {
		this.#a &&= (jn(this.#a), null), this.#o &&= (jn(this.#o), null), this.#s &&= (jn(this.#s), null), T && (De(this.#t), Oe(), De(k()));
		let t = this.#n.failed, n = (e) => {
			let { reset: n, invoke_onerror: r } = this.#v(e);
			r(), t && (this.#s = this.#S(() => {
				try {
					return Dn(() => {
						var r = U;
						r.b = this, r.f |= 128, t(this.#e, () => e, () => n);
					});
				} catch (e) {
					return pn(e, this.#i.parent), null;
				}
			}));
		};
		Ze(() => {
			var t;
			try {
				t = this.transform_error(e);
			} catch (e) {
				pn(e, this.#i && this.#i.parent);
				return;
			}
			typeof t == "object" && t && typeof t.then == "function" ? t.then(n, (e) => pn(e, this.#i && this.#i.parent)) : n(t);
		});
	}
};
function Y(e, t) {
	var n = t == null ? "" : typeof t == "object" ? `${t}` : t;
	n !== (e[he] ??= e.nodeValue) && (e[he] = n, e.nodeValue = `${n}`);
}
function Vr(e, t) {
	return Ur(e, t);
}
var Hr = /* @__PURE__ */ new Map();
function Ur(e, { target: t, anchor: n, props: i = {}, events: a, context: o, intro: s = !0, transformError: c }) {
	nn();
	var l = void 0, u = xn(() => {
		var s = n ?? t.appendChild(rn());
		zr(s, { pending: () => {} }, (t) => {
			Ge({});
			var n = j;
			if (o && (n.c = o), a && (i.$$events = a), T && Fr(t, null), l = e(t, i) || qe(), T && (U.nodes.end = E, E === null || E.nodeType !== 8 || E.data !== "]")) throw w(), ye;
			Ke();
		}, c);
		var u = /* @__PURE__ */ new Set(), d = (e) => {
			for (var n = 0; n < e.length; n++) {
				var r = e[n];
				if (!u.has(r)) {
					u.add(r);
					var i = Sr(r);
					for (let e of [t, document]) {
						var a = Hr.get(e);
						a === void 0 && (a = /* @__PURE__ */ new Map(), Hr.set(e, a));
						var o = a.get(r);
						o === void 0 ? (e.addEventListener(r, jr, { passive: i }), a.set(r, 1)) : a.set(r, o + 1);
					}
				}
			}
		};
		return d(r(wr)), Tr.add(d), () => {
			for (var e of u) for (let n of [t, document]) {
				var r = Hr.get(n), i = r.get(e);
				--i == 0 ? (n.removeEventListener(e, jr), r.delete(e), r.size === 0 && Hr.delete(n)) : r.set(e, i);
			}
			Tr.delete(d), s !== n && s.parentNode?.removeChild(s);
		};
	});
	return Wr.set(l, u), l;
}
var Wr = /* @__PURE__ */ new WeakMap();
function Gr(e, t) {
	let n = Wr.get(e);
	return n ? (Wr.delete(e), n(t)) : Promise.resolve();
}
//#endregion
//#region ui/node_modules/svelte/src/internal/client/dom/blocks/branches.js
var Kr = class {
	anchor;
	#e = /* @__PURE__ */ new Map();
	#t = /* @__PURE__ */ new Map();
	#n = /* @__PURE__ */ new Map();
	#r = /* @__PURE__ */ new Set();
	#i = !0;
	constructor(e, t = !0) {
		this.anchor = e, this.#i = t;
	}
	#a = (e) => {
		if (this.#e.has(e)) {
			var t = this.#e.get(e), n = this.#t.get(t);
			if (n) In(n), this.#r.delete(t);
			else {
				var r = this.#n.get(t);
				r && (In(r.effect), this.#t.set(t, r.effect), this.#n.delete(t), r.fragment.lastChild.remove(), this.anchor.before(r.fragment), n = r.effect);
			}
			for (let [t, n] of this.#e) {
				if (this.#e.delete(t), t === e) break;
				let r = this.#n.get(n);
				r && (jn(r.effect), this.#n.delete(n));
			}
			for (let [e, r] of this.#t) {
				if (e === t || this.#r.has(e)) continue;
				let i = () => {
					if (Array.from(this.#e.values()).includes(e)) {
						var t = document.createDocumentFragment();
						Rn(r, t), t.append(rn()), this.#n.set(e, {
							effect: r,
							fragment: t
						});
					} else jn(r);
					this.#r.delete(e), this.#t.delete(e);
				};
				this.#i || !n ? (this.#r.add(e), Pn(r, i, !1)) : i();
			}
		}
	};
	#o = (e) => {
		this.#e.delete(e);
		let t = Array.from(this.#e.values());
		for (let [e, n] of this.#n) t.includes(e) || (jn(n.effect), this.#n.delete(e));
	};
	ensure(e, t) {
		var n = P, r = ln();
		if (t && !this.#t.has(e) && !this.#n.has(e)) {
			if (r) {
				var i = document.createDocumentFragment(), a = rn();
				i.append(a), this.#n.set(e, {
					effect: Dn(() => t(a)),
					fragment: i
				});
			} else this.#t.set(e, Dn(() => t(this.anchor)));
		}
		if (this.#e.set(n, e), r) {
			for (let [t, r] of this.#t) t === e ? n.unskip_effect(r) : n.skip_effect(r);
			for (let [t, r] of this.#n) t === e ? n.unskip_effect(r.effect) : n.skip_effect(r.effect);
			n.oncommit(this.#a), n.ondiscard(this.#o);
		} else T && (this.anchor = E), this.#a(n);
	}
};
//#endregion
//#region ui/node_modules/svelte/src/internal/client/dom/blocks/if.js
function X(e, t, n = !1) {
	var r;
	T && (r = E, D());
	var i = new Kr(e), a = n ? S : 0;
	function o(e, t) {
		if (T) {
			var n = ke(r);
			if (e !== parseInt(n.substring(1))) {
				var a = k();
				De(a), i.anchor = a, Ee(!1), i.ensure(e, t), Ee(!0);
				return;
			}
		}
		i.ensure(e, t);
	}
	Tn(() => {
		var e = !1;
		t((t, n = 0) => {
			e = !0, o(n, t);
		}), e || o(-1, null);
	}, a);
}
//#endregion
//#region ui/node_modules/svelte/src/internal/client/dom/blocks/key.js
var qr = Symbol("NaN");
function Jr(e, t, n) {
	T && D();
	var r = new Kr(e), i = !Je();
	Tn(() => {
		var e = t();
		e !== e && (e = qr), i && typeof e == "object" && e && (e = {}), r.ensure(e, n);
	});
}
//#endregion
//#region ui/node_modules/svelte/src/internal/client/dom/blocks/each.js
function Yr(e, t) {
	return t;
}
function Xr(e, t, n) {
	for (var i = [], a = t.length, o, s = t.length, c = 0; c < a; c++) {
		let n = t[c];
		Pn(n, () => {
			if (o) {
				if (o.pending.delete(n), o.done.add(n), o.pending.size === 0) {
					var t = e.outrogroups;
					Zr(e, r(o.done)), t.delete(o), t.size === 0 && (e.outrogroups = null);
				}
			} else --s;
		}, !1);
	}
	if (s === 0) {
		var l = i.length === 0 && n !== null && e.pending.size === 0;
		if (l) {
			var u = n, d = u.parentNode;
			cn(d), d.append(u), e.items.clear();
		}
		Zr(e, t, !l);
	} else o = {
		pending: new Set(t),
		done: /* @__PURE__ */ new Set()
	}, (e.outrogroups ??= /* @__PURE__ */ new Set()).add(o);
}
function Zr(e, t, n = !0) {
	var r;
	if (e.pending.size > 0) {
		r = /* @__PURE__ */ new Set();
		for (let t of e.pending.values()) for (let n of t) r.add(e.items.get(n).e);
	}
	for (var i = 0; i < t.length; i++) {
		var a = t[i];
		r?.has(a) ? (a.f |= ie, Rn(a, document.createDocumentFragment())) : jn(t[i], n);
	}
}
var Qr;
function Z(t, n, i, a, o, s = null) {
	var c = t, l = /* @__PURE__ */ new Map();
	if (n & 4) {
		var u = t;
		c = T ? De(/* @__PURE__ */ an(u)) : u.appendChild(rn());
	}
	T && D();
	var d = null, f = /* @__PURE__ */ ht(() => {
		var t = i();
		return e(t) ? t : t == null ? [] : r(t);
	}), p, m = /* @__PURE__ */ new Map(), h = !0;
	function g(e) {
		v.effect.f & 16384 || (v.pending.delete(e), v.fallback = d, ei(v, p, c, n, a), d !== null && (p.length === 0 ? d.f & 33554432 ? (d.f ^= ie, ni(d, null, c)) : In(d) : Pn(d, () => {
			d = null;
		})));
	}
	function _(e) {
		v.pending.delete(e);
	}
	var v = {
		effect: Tn(() => {
			p = W(f);
			var e = p.length;
			let t = !1;
			T && ke(c) === "[!" != (e === 0) && (c = k(), De(c), Ee(!1), t = !0);
			for (var r = /* @__PURE__ */ new Set(), u = P, v = ln(), y = 0; y < e; y += 1) {
				T && E.nodeType === 8 && E.data === "]" && (c = E, t = !0, Ee(!1));
				var b = p[y], x = a(b, y), ee = h ? null : l.get(x);
				ee ? (ee.v && Kt(ee.v, b), ee.i && Kt(ee.i, y), v && u.unskip_effect(ee.e)) : (ee = ti(l, h ? c : Qr ??= rn(), b, x, y, o, n, i), h || (ee.e.f |= ie), l.set(x, ee)), r.add(x);
			}
			if (e === 0 && s && !d && (h ? d = Dn(() => s(c)) : (d = Dn(() => s(Qr ??= rn())), d.f |= ie)), e > r.size && Fe("", "", ""), T && e > 0 && De(k()), !h) {
				if (m.set(u, r), v) {
					for (let [e, t] of l) r.has(e) || u.skip_effect(t.e);
					u.oncommit(g), u.ondiscard(_);
				} else g(u);
			}
			t && Ee(!0), W(f);
		}),
		flags: n,
		items: l,
		pending: m,
		outrogroups: null,
		fallback: d
	};
	h = !1, T && (c = E);
}
function $r(e) {
	for (; e !== null && !(e.f & 32);) e = e.next;
	return e;
}
function ei(e, t, n, i, a) {
	var o = !!(i & 8), s = t.length, c = e.items, l = $r(e.effect.first), u, d = null, f, p = [], m = [], h, g, _, v;
	if (o) for (v = 0; v < s; v += 1) h = t[v], g = a(h, v), _ = c.get(g).e, _.f & 33554432 || (_.nodes?.a?.measure(), (f ??= /* @__PURE__ */ new Set()).add(_));
	for (v = 0; v < s; v += 1) {
		if (h = t[v], g = a(h, v), _ = c.get(g).e, e.outrogroups !== null) for (let t of e.outrogroups) t.pending.delete(_), t.done.delete(_);
		if (_.f & 8192 && (In(_), o && (_.nodes?.a?.unfix(), (f ??= /* @__PURE__ */ new Set()).delete(_))), _.f & 33554432) {
			if (_.f ^= ie, _ === l) ni(_, null, n);
			else {
				var y = d ? d.next : l;
				_ === e.effect.last && (e.effect.last = _.prev), _.prev && (_.prev.next = _.next), _.next && (_.next.prev = _.prev), ri(e, d, _), ri(e, _, y), ni(_, y, n), d = _, p = [], m = [], l = $r(d.next);
				continue;
			}
		}
		if (_ !== l) {
			if (u !== void 0 && u.has(_)) {
				if (p.length < m.length) {
					var b = m[0], x;
					d = b.prev;
					var ee = p[0], te = p[p.length - 1];
					for (x = 0; x < p.length; x += 1) ni(p[x], b, n);
					for (x = 0; x < m.length; x += 1) u.delete(m[x]);
					ri(e, ee.prev, te.next), ri(e, d, ee), ri(e, te, b), l = b, d = te, --v, p = [], m = [];
				} else u.delete(_), ni(_, l, n), ri(e, _.prev, _.next), ri(e, _, d === null ? e.effect.first : d.next), ri(e, d, _), d = _;
				continue;
			}
			for (p = [], m = []; l !== null && l !== _;) (u ??= /* @__PURE__ */ new Set()).add(l), m.push(l), l = $r(l.next);
			if (l === null) continue;
		}
		_.f & 33554432 || p.push(_), d = _, l = $r(_.next);
	}
	if (e.outrogroups !== null) {
		for (let t of e.outrogroups) t.pending.size === 0 && (Zr(e, r(t.done)), e.outrogroups?.delete(t));
		e.outrogroups.size === 0 && (e.outrogroups = null);
	}
	if (l !== null || u !== void 0) {
		var S = [];
		if (u !== void 0) for (_ of u) _.f & 8192 || S.push(_);
		for (; l !== null;) !(l.f & 8192) && l !== e.fallback && S.push(l), l = $r(l.next);
		var ne = S.length;
		if (ne > 0) {
			var re = i & 4 && s === 0 ? n : null;
			if (o) {
				for (v = 0; v < ne; v += 1) S[v].nodes?.a?.measure();
				for (v = 0; v < ne; v += 1) S[v].nodes?.a?.fix();
			}
			Xr(e, S, re);
		}
	}
	o && Ze(() => {
		if (f !== void 0) for (_ of f) _.nodes?.a?.apply();
	});
}
function ti(e, t, n, r, i, a, o, s) {
	var c = o & 1 ? o & 16 ? Ht(n) : /* @__PURE__ */ Ut(n, !1, !1) : null, l = o & 2 ? Ht(i) : null;
	return {
		v: c,
		i: l,
		e: Dn(() => (a(t, c ?? n, l ?? i, s), () => {
			e.delete(r);
		}))
	};
}
function ni(e, t, n) {
	if (e.nodes) for (var r = e.nodes.start, i = e.nodes.end, a = t && !(t.f & 33554432) ? t.nodes.start : n; r !== null;) {
		var o = /* @__PURE__ */ on(r);
		if (a.before(r), r === i) return;
		r = o;
	}
}
function ri(e, t, n) {
	t === null ? e.effect.first = n : t.next = n, n === null ? e.effect.last = t : n.prev = t;
}
function ii(e, t, n = !1, r = !1, i = !1, a = !1) {
	var o = e, s = "";
	if (n) {
		var c = e;
		T && (o = De(/* @__PURE__ */ an(c)));
	}
	V(() => {
		var e = U;
		if (s === (s = t() ?? "")) {
			T && D();
			return;
		}
		if (n && !T) {
			e.nodes = null, c.innerHTML = s, s !== "" && Fr(/* @__PURE__ */ an(c), c.lastChild);
			return;
		}
		if (e.nodes !== null && (Mn(e.nodes.start, e.nodes.end), e.nodes = null), s !== "") {
			if (T) {
				for (var a = E.data, l = D(), u = l; l !== null && (l.nodeType !== 8 || l.data !== "");) u = l, l = /* @__PURE__ */ on(l);
				if (l === null) throw w(), ye;
				Fr(E, u), o = De(l);
				return;
			}
			var d = un(r ? "svg" : i ? "math" : "template", r ? xe : i ? Se : void 0);
			d.innerHTML = s;
			var f = r || i ? d : d.content;
			if (Fr(/* @__PURE__ */ an(f), f.lastChild), r || i) for (; /* @__PURE__ */ an(f);) o.before(/* @__PURE__ */ an(f));
			else o.before(f);
		}
	});
}
//#endregion
//#region ui/node_modules/svelte/src/internal/client/dom/css.js
function ai(e, t) {
	Sn(() => {
		e = U?.parent?.nodes?.start ?? e;
		var n = e.getRootNode(), r = n.host ? n : n.head ?? n.ownerDocument.head;
		if (!r.querySelector("#" + t.hash)) {
			let e = un("style");
			e.id = t.hash, e.textContent = t.code, r.appendChild(e);
		}
	});
}
//#endregion
//#region ui/node_modules/svelte/src/internal/client/dom/elements/actions.js
function oi(e, t, n) {
	Sn(() => {
		var r = G(() => t(e, n?.()) || {});
		if (n && r?.update) {
			var i = !1, a = {};
			wn(() => {
				var e = n();
				pr(e), i && je(a, e) && (a = e, r.update(e));
			}), i = !0;
		}
		if (r?.destroy) return () => r.destroy();
	});
}
//#endregion
//#region ui/node_modules/svelte/src/internal/client/dom/elements/attachments.js
function si(e, t) {
	var n = void 0, r;
	En(() => {
		n !== (n = t()) && (r &&= (jn(r), null), n && (r = Dn(() => {
			Sn(() => n(e));
		})));
	});
}
//#endregion
//#region ui/node_modules/clsx/dist/clsx.mjs
function ci(e) {
	var t, n, r = "";
	if (typeof e == "string" || typeof e == "number") r += e;
	else if (typeof e == "object") {
		if (Array.isArray(e)) {
			var i = e.length;
			for (t = 0; t < i; t++) e[t] && (n = ci(e[t])) && (r && (r += " "), r += n);
		} else for (n in e) e[n] && (r && (r += " "), r += n);
	}
	return r;
}
function li() {
	for (var e, t, n = 0, r = "", i = arguments.length; n < i; n++) (e = arguments[n]) && (t = ci(e)) && (r && (r += " "), r += t);
	return r;
}
//#endregion
//#region ui/node_modules/svelte/src/internal/shared/attributes.js
function ui(e) {
	return typeof e == "object" ? li(e) : e ?? "";
}
var di = [..." 	\n\r\f\xA0\v﻿"];
function fi(e, t, n) {
	var r = e == null ? "" : "" + e;
	if (t && (r = r ? r + " " + t : t), n) {
		for (var i of Object.keys(n)) if (n[i]) r = r ? r + " " + i : i;
		else if (r.length) for (var a = i.length, o = 0; (o = r.indexOf(i, o)) >= 0;) {
			var s = o + a;
			(o === 0 || di.includes(r[o - 1])) && (s === r.length || di.includes(r[s])) ? r = (o === 0 ? "" : r.substring(0, o)) + r.substring(s + 1) : o = s;
		}
	}
	return r === "" ? null : r;
}
function pi(e, t = !1) {
	var n = t ? " !important;" : ";", r = "";
	for (var i of Object.keys(e)) {
		var a = e[i];
		a != null && a !== "" && (r += " " + i + ": " + a + n);
	}
	return r;
}
function mi(e) {
	return e[0] !== "-" || e[1] !== "-" ? e.toLowerCase() : e;
}
function hi(e, t) {
	if (t) {
		var n = "", r, i;
		if (Array.isArray(t) ? (r = t[0], i = t[1]) : r = t, e) {
			e = String(e).replaceAll(/\/\*.*?\*\//g, "").trim();
			var a = !1, o = 0, s = !1, c = [];
			r && c.push(...Object.keys(r).map(mi)), i && c.push(...Object.keys(i).map(mi));
			var l = 0, u = -1;
			let t = e.length;
			for (var d = 0; d < t; d++) {
				var f = e[d];
				if (s ? f === "/" && e[d - 1] === "*" && (s = !1) : a ? a === f && (a = !1) : f === "/" && e[d + 1] === "*" ? s = !0 : f === "\"" || f === "'" ? a = f : f === "(" ? o++ : f === ")" && o--, !s && a === !1 && o === 0) {
					if (f === ":" && u === -1) u = d;
					else if (f === ";" || d === t - 1) {
						if (u !== -1) {
							var p = mi(e.substring(l, u).trim());
							if (!c.includes(p)) {
								f !== ";" && d++;
								var m = e.substring(l, d).trim();
								n += " " + m + ";";
							}
						}
						l = d + 1, u = -1;
					}
				}
			}
		}
		return r && (n += pi(r)), i && (n += pi(i, !0)), n = n.trim(), n === "" ? null : n;
	}
	return e == null ? null : String(e);
}
//#endregion
//#region ui/node_modules/svelte/src/internal/client/dom/elements/class.js
function Q(e, t, n, r, i, a) {
	var o = e[pe];
	if (T || o !== n || o === void 0) {
		var s = fi(n, r, a);
		(!T || s !== e.getAttribute("class")) && (s == null ? e.removeAttribute("class") : t ? e.className = s : e.setAttribute("class", s)), e[pe] = n;
	} else if (a && i !== a) for (var c in a) {
		var l = !!a[c];
		(i == null || l !== !!i[c]) && e.classList.toggle(c, l);
	}
	return a;
}
//#endregion
//#region ui/node_modules/svelte/src/internal/client/dom/elements/style.js
function gi(e, t = {}, n, r) {
	for (var i in n) {
		var a = n[i];
		t[i] !== a && (n[i] == null ? e.style.removeProperty(i) : e.style.setProperty(i, a, r));
	}
}
function _i(e, t, n, r) {
	var i = e[me];
	if (T || i !== t) {
		var a = hi(t, r);
		(!T || a !== e.getAttribute("style")) && (a == null ? e.removeAttribute("style") : e.style.cssText = a), e[me] = t;
	} else r && (Array.isArray(r) ? (gi(e, n?.[0], r[0]), gi(e, n?.[1], r[1], "important")) : gi(e, n, r));
	return r;
}
//#endregion
//#region ui/node_modules/svelte/src/internal/client/dom/elements/bindings/select.js
function vi(e, t) {
	t ? e.hasAttribute("selected") || e.setAttribute("selected", "") : e.removeAttribute("selected");
}
function yi(e, t) {
	var n = !("__defaultValue" in e);
	(n || e.__defaultValue !== t) && (e.__defaultValue = t, bi(e, !n || "__value" in e));
}
function bi(t, n) {
	var r = t.__defaultValue, i = t.multiple, a = i ? r ?? [] : null;
	if (!i || e(a)) {
		var o = t.selectedIndex, s = n && i ? new Set(t.selectedOptions) : null;
		for (var c of t.options) {
			var l = Ci(c);
			vi(c, i ? a.includes(l) : Zt(l, r));
		}
		if (n) {
			if (s !== null) for (c of t.options) {
				var u = s.has(c);
				c.selected !== u && (c.selected = u);
			}
			else t.selectedIndex !== o && (t.selectedIndex = o);
		}
	}
}
function xi(t, n, r = !1) {
	if (t.multiple) {
		if (n == null) return;
		if (!e(n)) return we();
		for (var i of t.options) i.selected = n.includes(Ci(i));
		return;
	}
	for (i of t.options) if (Zt(Ci(i), n)) {
		i.selected = !0;
		return;
	}
	(!r || n !== void 0) && (t.selectedIndex = -1);
}
function Si(e) {
	var t = new MutationObserver((t) => {
		t.every(wi) || ("__defaultValue" in e && bi(e, !1), "__value" in e && xi(e, e.__value));
	});
	t.observe(e, {
		childList: !0,
		subtree: !0,
		attributes: !0,
		attributeFilter: ["value"]
	}), vn(() => {
		t.disconnect();
	});
}
function Ci(e) {
	return "__value" in e ? e.__value : e.value;
}
function wi(e) {
	if (e.target.closest("selectedcontent") !== null) return !0;
	if (e.type === "childList") {
		var t = [...e.addedNodes, ...e.removedNodes];
		return t.length > 0 && t.every((e) => e.nodeName === "SELECTEDCONTENT");
	}
	return !1;
}
//#endregion
//#region ui/node_modules/svelte/src/internal/client/dom/elements/attributes.js
var Ti = Symbol("class"), Ei = Symbol("style"), Di = Symbol("is custom element"), Oi = Symbol("is html"), ki = ve ? "link" : "LINK", Ai = ve ? "input" : "INPUT", ji = ve ? "option" : "OPTION", Mi = ve ? "select" : "SELECT";
function Ni(e) {
	if (T) {
		var t = !1, n = () => {
			if (!t) {
				if (t = !0, e.hasAttribute("value")) {
					var n = e.value;
					$(e, "value", null), e.value = n;
				}
				if (e.hasAttribute("checked")) {
					var r = e.checked;
					$(e, "checked", null), e.checked = r;
				}
			}
		};
		e[ge] = n, Ze(n), at();
	}
}
function $(e, t, n, r) {
	var i = Ii(e);
	T && (i[t] = e.getAttribute(t), t === "src" || t === "srcset" || t === "href" && e.nodeName === ki) || i[t] !== (i[t] = n) && (t === "loading" && (e[de] = n), n == null ? e.removeAttribute(t) : typeof n != "string" && Ri(e).has(t) ? e[t] = n : e.setAttribute(t, n));
}
function Pi(e, t, n, r, i = !1, a = !1) {
	T && i && e.nodeName === Ai && ("defaultValue" in n || "defaultChecked" in n || Ni(e));
	var o = Ii(e), s = o[Di], c = !o[Oi];
	let l = T && s;
	l && Ee(!1);
	var u = t || {}, d = e.nodeName === ji, f = e.nodeName === Mi;
	for (var p in t) !(p in n) && p[0] + p[1] !== "$$" && (n[p] = null);
	n.class ? n.class = ui(n.class) : (r || n[Ti]) && (n.class = null), n[Ei] && (n.style ??= null);
	var m = Ri(e);
	if (e.nodeName === Ai && "type" in n && ("value" in n || "__value" in n)) {
		var h = n.type;
		(h !== u.type || h === void 0 && e.hasAttribute("type")) && (u.type = h, $(e, "type", h, a));
	}
	for (let i in n) {
		let l = n[i];
		if (d && i === "value" && l == null) {
			e.value = e.__value = "", u[i] = l;
			continue;
		}
		if (i === "class") {
			Q(e, e.namespaceURI === "http://www.w3.org/1999/xhtml", l, r, t?.[Ti], n[Ti]), u[i] = l, u[Ti] = n[Ti];
			continue;
		}
		if (i === "style") {
			_i(e, l, t?.[Ei], n[Ei]), u[i] = l, u[Ei] = n[Ei];
			continue;
		}
		var g = u[i];
		if (l !== g || l === void 0 && e.hasAttribute(i)) {
			u[i] = l;
			var _ = i[0] + i[1];
			if (_ !== "$$") {
				if (_ === "on") {
					let t = {}, n = "$$" + i, r = i.slice(2);
					var v = _r(r);
					if (hr(r) && (r = r.slice(0, -7), t.capture = !0), !v && g) {
						if (l != null) continue;
						e.removeEventListener(r, u[n], t), u[n] = null;
					}
					if (v) K(r, e, l), Or([r]);
					else if (l != null) {
						function a(e) {
							u[i].call(this, e);
						}
						u[n] = Er(r, e, a, t);
					}
				} else if (i === "style") $(e, i, l);
				else if (i === "autofocus") nt(e, !!l);
				else if (!s && (i === "__value" || i === "value" && l != null)) e.value = e.__value = l;
				else if (i === "selected" && d) vi(e, l);
				else {
					var y = i;
					c || (y = br(y));
					var b = y === "defaultValue" || y === "defaultChecked";
					if (f && y === "defaultValue") continue;
					if (l == null && !s && !b) {
						if (o[i] = null, y === "value" || y === "checked") {
							let n = e, r = t === void 0;
							if (y === "value") {
								let e = n.defaultValue;
								n.removeAttribute(y), n.defaultValue = e, n.value = n.__value = r ? e : null;
							} else {
								let e = n.defaultChecked;
								n.removeAttribute(y), n.defaultChecked = e, n.checked = r ? e : !1;
							}
						} else e.removeAttribute(i);
					} else b || (s || typeof l != "string") && m.has(y) ? (e[y] = l, y in o && (o[y] = C)) : typeof l != "function" && $(e, y, l, a);
				}
			}
		}
	}
	return l && Ee(!0), u;
}
function Fi(e, t, n = [], r = [], i = [], a, o = !1, s = !1) {
	ct(i, n, r, (n) => {
		var r = void 0, i = {}, c = e.nodeName === Mi, l = !1;
		if (En(() => {
			var u = t(...n.map(W)), d = Pi(e, r, u, a, o, s);
			if (l && c) {
				var f = e;
				"defaultValue" in u && yi(f, u.defaultValue), "value" in u && xi(f, u.value);
			}
			for (let e of Object.getOwnPropertySymbols(i)) u[e] || jn(i[e]);
			for (let t of Object.getOwnPropertySymbols(u)) {
				var p = u[t];
				t.description === "@attach" && (!r || p !== r[t]) && (i[t] && jn(i[t]), i[t] = Dn(() => si(e, () => p))), d[t] = p;
			}
			r = d;
		}), c) {
			var u = e;
			Sn(() => {
				var e = r;
				"defaultValue" in e && yi(u, e.defaultValue), xi(u, e.value, !0), Si(u);
			});
		}
		l = !0;
	});
}
function Ii(e) {
	return e[fe] ??= {
		[Di]: e.nodeName.includes("-"),
		[Oi]: e.namespaceURI === be
	};
}
var Li = /* @__PURE__ */ new Map();
function Ri(e) {
	var t = e.getAttribute("is") || e.nodeName, n = Li.get(t);
	if (n) return n;
	Li.set(t, n = /* @__PURE__ */ new Set());
	for (var r, i = e, a = Element.prototype; a !== i;) {
		for (var s in r = o(i), r) r[s].set && s !== "innerHTML" && s !== "textContent" && s !== "innerText" && n.add(s);
		i = l(i);
	}
	return n;
}
//#endregion
//#region ui/node_modules/svelte/src/internal/client/dom/elements/bindings/input.js
function zi(e, t, n = t) {
	var r = /* @__PURE__ */ new WeakSet();
	st(e, "input", async (i) => {
		var a = i ? e.defaultValue : e.value;
		if (a = Bi(e) ? Vi(a) : a, n(a), P !== null && r.add(P), await ur(), a !== (a = t())) {
			var o = e.selectionStart, s = e.selectionEnd, c = e.value.length;
			if (e.value = a ?? "", s !== null) {
				var l = e.value.length;
				o === s && s === c && l > c ? (e.selectionStart = l, e.selectionEnd = l) : (e.selectionStart = o, e.selectionEnd = Math.min(s, l));
			}
		}
	}), (T && e.defaultValue !== e.value || G(t) == null && e.value) && (n(Bi(e) ? Vi(e.value) : e.value), P !== null && r.add(P)), wn(() => {
		var n = t();
		if (e === document.activeElement) {
			var i = P;
			if (r.has(i)) return;
		}
		Bi(e) && n === Vi(e.value) || (e.type !== "date" || n || e.value) && n !== e.value && (e.value = n ?? "");
	});
}
function Bi(e) {
	var t = e.type;
	return t === "number" || t === "range";
}
function Vi(e) {
	return e === "" ? null : +e;
}
var Hi = /* @__PURE__ */ new class e {
	#e = /* @__PURE__ */ new WeakMap();
	#t;
	#n;
	static entries = /* @__PURE__ */ new WeakMap();
	constructor(e) {
		this.#n = e;
	}
	observe(e, t) {
		var n = this.#e.get(e) || /* @__PURE__ */ new Set();
		return n.add(t), this.#e.set(e, n), this.#r().observe(e, this.#n), () => {
			var n = this.#e.get(e);
			n.delete(t), n.size === 0 && (this.#e.delete(e), this.#t.unobserve(e));
		};
	}
	#r() {
		return this.#t ??= new ResizeObserver((t) => {
			for (var n of t) {
				e.entries.set(n.target, n);
				for (var r of this.#e.get(n.target) || []) r(n);
			}
		});
	}
}({ box: "border-box" });
function Ui(e, t, n) {
	var r = Hi.observe(e, () => n(e[t]));
	Sn(() => (G(() => n(e[t])), r));
}
//#endregion
//#region ui/node_modules/svelte/src/internal/client/dom/elements/bindings/this.js
function Wi(e, t) {
	return e === t || e?.[ce] === t;
}
function Gi(e = qe(), t, n, r) {
	var i = j.r, a = U;
	return Sn(() => {
		var o, s;
		return wn(() => {
			o = s, s = r?.() || [], G(() => {
				Wi(n(...s), e) || (t(e, ...s), o && Wi(n(...o), e) && t(null, ...o));
			});
		}), () => {
			let r = a;
			for (; r !== i && r.parent !== null && r.parent.f & 33554432;) r = r.parent;
			let o = () => {
				s && Wi(n(...s), e) && t(null, ...s);
			}, c = r.teardown;
			r.teardown = () => {
				o(), c?.();
			};
		};
	}), e;
}
//#endregion
//#region ui/node_modules/svelte/src/internal/client/reactivity/store.js
var Ki = !1;
function qi(e) {
	var t = Ki;
	try {
		return Ki = !1, [e(), Ki];
	} finally {
		Ki = t;
	}
}
//#endregion
//#region ui/node_modules/svelte/src/internal/client/reactivity/props.js
function Ji(e, t, n, r) {
	var i = !0, o = !!(n & 8), s = !!(n & 16), c = r, l = !0, u = void 0, d = () => s && i ? (u ??= /* @__PURE__ */ ft(r), W(u)) : (l && (l = !1, c = s ? G(r) : r), c);
	let f;
	if (o) {
		var p = ce in e || ue in e;
		f = a(e, t)?.set ?? (p && t in e ? (n) => e[t] = n : void 0);
	}
	var m, h = !1;
	o ? [m, h] = qi(() => e[t]) : m = e[t], m === void 0 && r !== void 0 && (m = d(), f && (i && Be(t), f(m)));
	var g = i ? () => {
		var n = e[t];
		return n === void 0 ? d() : (l = !0, n);
	} : () => {
		var n = e[t];
		return n !== void 0 && (c = void 0), n === void 0 ? c : n;
	};
	if (i && !(n & 4)) return g;
	if (f) {
		var _ = e.$$legacy;
		return (function(e, t) {
			return arguments.length > 0 ? ((!i || !t || _ || h) && f(t ? g() : e), e) : g();
		});
	}
	var v = !1, y = (n & 1 ? ft : ht)(() => (v = !1, g()));
	o && W(y);
	var b = U;
	return (function(e, t) {
		if (arguments.length > 0) {
			let n = t ? W(y) : i && o ? L(e) : e;
			return I(y, n), v = !0, c !== void 0 && (c = n), e;
		}
		return Vn && v || b.f & 16384 ? y.v : W(y);
	});
}
function Yi(e) {
	j === null && Ne("onMount"), yn(() => {
		let t = G(e);
		if (typeof t == "function") return t;
	});
}
//#endregion
//#region ui/node_modules/svelte/src/internal/disclose-version.js
typeof window < "u" && ((window.__svelte ??= {}).v ??= /* @__PURE__ */ new Set()).add("5");
//#endregion
//#region ui/src/lib/prefs.ts
function Xi(e, t) {
	try {
		let n = localStorage.getItem(e);
		return n === null ? t : JSON.parse(n);
	} catch {
		return t;
	}
}
function Zi(e, t) {
	try {
		localStorage.setItem(e, JSON.stringify(t));
	} catch {}
}
//#endregion
//#region ui/src/lib/text.ts
var Qi = (e) => String(e instanceof Error ? e.message : e), $i = new Intl.Collator(void 0, {
	numeric: !0,
	sensitivity: "base"
});
function ea(e, t) {
	let n = (e) => e.sort[t.id] ?? "";
	return [...e].sort((e, r) => {
		let i = n(e), a = n(r), o = typeof i == "number" && typeof a == "number" ? i - a : $i.compare(String(i), String(a));
		return (t.desc ? -o : o) || e.id.localeCompare(r.id);
	});
}
function ta(e, t) {
	return e.filter((e) => typeof e.lastUsed == "number" && e.lastUsed > 0 && (e.progress ?? 0) < 1).sort((e, t) => t.lastUsed - e.lastUsed || e.id.localeCompare(t.id)).slice(0, t);
}
var na = /* @__PURE__ */ new Map(), ra = /* @__PURE__ */ new Map();
function ia(e, t) {
	let n = e.text.toLowerCase();
	return t.toLowerCase().split(/\s+/).filter(Boolean).every((e) => n.includes(e));
}
var aa = " › ", oa = (e, t) => (e ?? []).some((e) => e === t || e.startsWith(t + " › "));
function sa(e, t) {
	let n = /* @__PURE__ */ new Map();
	for (let [t, r] of e) {
		let e = t.split(aa);
		e.forEach((t, i) => {
			let a = e.slice(0, i + 1).join(aa), o = n.get(a) ?? {
				path: a,
				name: t,
				depth: i,
				count: 0,
				kids: !1
			};
			o.count += r, i < e.length - 1 && (o.kids = !0), n.set(a, o);
		});
	}
	return [...n.values()].sort((e, t) => e.path.localeCompare(t.path)).filter((e) => {
		let n = e.path.split(aa);
		return n.slice(0, -1).every((e, r) => t.has(n.slice(0, r + 1).join(aa)));
	});
}
function ca(e, t, n = []) {
	let r = /* @__PURE__ */ new Map();
	for (let n of e) for (let e of t(n) ?? []) r.set(e, (r.get(e) ?? 0) + 1);
	let i = [...r].filter(([e]) => !n.includes(e)).sort((e, t) => e[0].localeCompare(t[0]));
	return [...n.map((e) => [e, r.get(e) ?? 0]), ...i];
}
function la(e, t, n, r) {
	let i = /* @__PURE__ */ new Map(), a = (e) => i.get(e.id), o = (e) => (typeof e.tabs == "function" ? e.tabs() : e.tabs) ?? [], s = (e, t) => {
		if (e.from) return [];
		let n = o(e);
		return n.length ? n.map((e) => ({
			...e,
			id: `${t}␟${e.id}`
		})) : [{
			id: `${t}␟`,
			title: e.title
		}];
	}, c = (e) => {
		let t = /* @__PURE__ */ new Map();
		for (let n of e) {
			let e = a(n);
			e && t.set(e.part, [...t.get(e.part) ?? [], e.item]);
		}
		return t;
	}, l = (e, t) => {
		let n = /* @__PURE__ */ new Set();
		return e.flat().filter((e) => !n.has(t(e)) && !!n.add(t(e)));
	}, u = (e) => r.find((t) => t[e]), d = u("drop")?.drop;
	return {
		id: e,
		title: t,
		icon: n,
		noun: r[0].noun,
		async load() {
			i.clear();
			let e = await Promise.all(r.map((e) => e.load().catch(() => []))), t = /* @__PURE__ */ new Set();
			return e.flatMap((e, n) => e.flatMap((e) => {
				if (e.note && !(e.from ?? r[n].from)) {
					if (t.has(e.note)) return [];
					t.add(e.note);
				}
				let a = {
					...e,
					id: `${n}␟${e.id}`,
					tab: r[n].from ? void 0 : `${n}␟${o(r[n]).length ? e.tab ?? "" : ""}`,
					from: e.from ?? r[n].from
				};
				return i.set(a.id, {
					part: r[n],
					item: e
				}), [a];
			}));
		},
		tabs: () => r.flatMap(s),
		groupsTitle: r.map((e) => e.groupsTitle).find(Boolean),
		groupOrder: l(r.map((e) => e.groupOrder ?? []), (e) => e),
		regroup: r.some((e) => e.regroup) ? async (e, t) => {
			for (let [n, r] of c(e)) await n.regroup?.(r, t);
		} : void 0,
		layouts: l(r.map((e) => e.layouts), (e) => e),
		tableColumns: u("tableColumns")?.tableColumns,
		from: r.every((e) => e.from) ? r[0].from : void 0,
		homes: l(r.map((e) => e.homes ?? []), (e) => e.from),
		sorts: l(r.map((e) => e.sorts), (e) => e.id),
		search: r[0].search,
		empty: r.map((e) => e.empty).join(" "),
		emptyActions: u("emptyActions")?.emptyActions,
		initialTools: r.flatMap((e) => e.initialTools ?? []),
		detail: (e) => {
			let t = a(e);
			return t ? t.part.detail(t.item) : {
				title: e.title,
				actions: []
			};
		},
		add: u("add")?.add,
		drop: d ? {
			hint: d.hint,
			accept: d.accept,
			run: (e, t) => d.run(e, t)
		} : void 0,
		tools: r.some((e) => e.tools) ? async () => (await Promise.all(r.map((e) => e.tools?.() ?? []))).flat() : void 0,
		watch: (e) => {
			let t = r.map((t) => t.watch?.(e));
			return () => t.forEach((e) => e?.());
		},
		keys: Object.assign({}, ...r.map((e) => Object.fromEntries(Object.entries(e.keys ?? {}).map(([t, n]) => [t, (t) => {
			let r = a(t);
			r?.part === e && n(r.item);
		}])))),
		open: (e) => {
			let t = a(e);
			t?.part.open?.(t.item);
		},
		many: (e) => {
			let t = c(e);
			if (t.size !== 1) return [];
			let [[n, r]] = [...t];
			return n.many?.(r) ?? [];
		}
	};
}
var ua = (e) => e.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""), da = (e) => e.subject ?? ua(e.title), fa = /* @__PURE__ */ new Map();
function pa(e) {
	let t = /* @__PURE__ */ new Map();
	for (let n of e) t.set(da(n), [...t.get(da(n)) ?? [], n]);
	return [...t].map(([e, t]) => {
		if (t.length === 1) return t[0];
		let n = t.map((e) => e.id).join("\n"), r = fa.get(n);
		if (!r || t.some((e, t) => r.members[t] !== e.id)) {
			let i = t.find((t) => ua(t.title) === e)?.title ?? t[0].title, a = t[0].icon;
			r = {
				id: t[0].id,
				title: i,
				icon: a,
				by: t[0].by,
				subject: e,
				members: t.map((e) => e.id),
				from: t.every((e) => e.from) ? t[0].from : void 0,
				source: async () => la(t[0].id, i, a, await Promise.all(t.map((e) => e.source())))
			}, fa.set(n, r);
		}
		return r;
	});
}
//#endregion
//#region ui/src/lib/keys.ts
var ma = !1, ha = /^(Meta|OS|Super|Hyper)(Left|Right)?$/;
if (typeof window < "u") {
	let e = (e) => (t) => {
		(ha.test(t.key) || ha.test(t.code)) && (ma = e);
	};
	window.addEventListener("keydown", e(!0), !0), window.addEventListener("keyup", e(!1), !0), window.addEventListener("blur", () => {
		ma = !1;
	});
}
function ga(e) {
	return e.metaKey || ma || e.getModifierState?.("Super") || e.getModifierState?.("OS") || !1;
}
//#endregion
//#region ui/src/lib/marquee.ts
var _a = 5;
function va(e, t) {
	let n = t, r = null, i = null, a = {
		x: 0,
		y: 0
	}, o = (t, n) => {
		let r = e.getBoundingClientRect();
		return {
			x: t - r.left + e.scrollLeft,
			y: n - r.top + e.scrollTop
		};
	};
	function s(t, a) {
		if (!r || !i) return;
		let s = o(t, a), c = Math.min(r.x, s.x), l = Math.min(r.y, s.y), u = Math.max(r.x, s.x), d = Math.max(r.y, s.y);
		Object.assign(i.style, {
			left: `${c}px`,
			top: `${l}px`,
			width: `${u - c}px`,
			height: `${d - l}px`
		});
		let f = e.getBoundingClientRect(), p = [];
		for (let t of e.querySelectorAll("[data-pick]")) {
			let n = t.getBoundingClientRect(), r = n.left - f.left + e.scrollLeft, i = n.top - f.top + e.scrollTop;
			r < u && r + n.width > c && i < d && i + n.height > l && p.push(t.dataset.pick);
		}
		n.pick(p, r.add);
	}
	let c = (e) => e.button !== 0 || !!e.target.closest("input, textarea, select, a, [contenteditable], [draggable=true]");
	function l(t) {
		c(t) || t.offsetX > e.clientWidth && t.target === e || (t.preventDefault(), e.closest("[tabindex]")?.focus({ preventScroll: !0 }));
	}
	function u(t) {
		c(t) || t.pointerType === "touch" || t.offsetX > e.clientWidth && t.target === e || (r = {
			...o(t.clientX, t.clientY),
			add: t.ctrlKey || t.metaKey || t.shiftKey,
			id: t.pointerId
		}, a = {
			x: t.clientX,
			y: t.clientY
		});
	}
	function d(t) {
		if (!r || t.pointerId !== r.id) return;
		if (a = {
			x: t.clientX,
			y: t.clientY
		}, !i) {
			let n = o(t.clientX, t.clientY);
			if (Math.hypot(n.x - r.x, n.y - r.y) < _a) return;
			i = document.createElement("div"), i.className = "marquee", e.append(i), e.setPointerCapture(t.pointerId), window.getSelection()?.removeAllRanges();
		}
		let n = e.getBoundingClientRect();
		t.clientY < n.top + 24 ? e.scrollTop -= 16 : t.clientY > n.bottom - 24 && (e.scrollTop += 16), s(t.clientX, t.clientY);
	}
	function f(t) {
		if (!r || t.pointerId !== r.id) return;
		let n = !!i;
		if (i?.remove(), i = null, r = null, !n) return;
		let a = (e) => {
			e.stopPropagation(), e.preventDefault();
		};
		e.addEventListener("click", a, {
			capture: !0,
			once: !0
		}), setTimeout(() => e.removeEventListener("click", a, { capture: !0 }), 0);
	}
	let p = () => {
		i && s(a.x, a.y);
	};
	return e.addEventListener("mousedown", l), e.addEventListener("pointerdown", u), e.addEventListener("pointermove", d), e.addEventListener("pointerup", f), e.addEventListener("pointercancel", f), e.addEventListener("scroll", p), {
		update(e) {
			n = e;
		},
		destroy() {
			i?.remove(), e.removeEventListener("mousedown", l), e.removeEventListener("pointerdown", u), e.removeEventListener("pointermove", d), e.removeEventListener("pointerup", f), e.removeEventListener("pointercancel", f), e.removeEventListener("scroll", p);
		}
	};
}
//#endregion
//#region ui/src/lib/back.ts
var ya = globalThis, ba = ya.kandinskyBackStack ??= ya.atlasBackStack ?? [];
ya.atlasBackStack = ba;
function xa(e, t) {
	let n = {
		close: e,
		shown: t
	};
	return ba.push(n), () => {
		let e = ba.lastIndexOf(n);
		e >= 0 && ba.splice(e, 1);
	};
}
//#endregion
//#region ui/src/components/Select.svelte
var Sa = /* @__PURE__ */ q("<span class=\"n svelte-ifm9j5\"> </span>"), Ca = /* @__PURE__ */ q("<li role=\"option\"><span class=\"l svelte-ifm9j5\"> </span><!></li>"), wa = /* @__PURE__ */ q("<ul class=\"menu svelte-ifm9j5\" role=\"listbox\" tabindex=\"-1\"></ul>"), Ta = /* @__PURE__ */ q("<div class=\"select svelte-ifm9j5\"><button type=\"button\" class=\"trigger svelte-ifm9j5\" aria-haspopup=\"listbox\"><span class=\"cur svelte-ifm9j5\"> </span> <svg viewBox=\"0 0 16 16\" width=\"12\" height=\"12\" aria-hidden=\"true\" class=\"svelte-ifm9j5\"><path d=\"M4 6l4 4 4-4\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"></path></svg></button> <!></div>"), Ea = {
	hash: "svelte-ifm9j5",
	code: ".select.svelte-ifm9j5 {position:relative;display:inline-block;min-width:180px;max-width:100%;}.trigger.svelte-ifm9j5 {display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;font:inherit;font-size:calc(13px * var(--ui-scale, 1));color:var(--text);background:var(--bg-elev);border:1px solid var(--border-strong);border-radius:var(--radius-sm);padding:5px 9px;text-align:left;}.trigger.svelte-ifm9j5:hover {border-color:var(--text-faint);}.trigger.svelte-ifm9j5:focus-visible, .trigger[aria-expanded=\"true\"].svelte-ifm9j5 {outline:none;border-color:var(--accent);}.cur.svelte-ifm9j5 {overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}svg.svelte-ifm9j5 {flex:none;color:var(--text-muted);}.menu.svelte-ifm9j5 {position:absolute;z-index:50;top:calc(100% + 4px);left:0;min-width:100%;max-width:460px;max-height:300px;overflow:auto;margin:0;padding:4px;list-style:none;background:var(--bg-elev);border:1px solid var(--border-strong);border-radius:var(--radius-sm);box-shadow:var(--shadow-pop);}li.svelte-ifm9j5 {display:flex;flex-direction:column;gap:1px;padding:5px 9px;border-radius:4px;cursor:pointer;color:var(--text);font-size:calc(13px * var(--ui-scale, 1));}li.on.svelte-ifm9j5 {background:var(--bg-hover);}li.cur.svelte-ifm9j5 .l:where(.svelte-ifm9j5) {color:var(--accent);font-weight:600;}.n.svelte-ifm9j5 {color:var(--text-muted);font-size:.86em;}"
};
function Da(e, t) {
	Ge(t, !0), ai(e, Ea);
	let n = /* @__PURE__ */ F(!1), r = /* @__PURE__ */ F(0), i, a = /* @__PURE__ */ F(void 0), o = /* @__PURE__ */ N(() => t.options.find((e) => e.value === t.value));
	yn(() => {
		if (W(n)) return xa(() => I(n, !1));
	});
	function s() {
		I(r, Math.max(0, t.options.findIndex((e) => e.value === t.value)), !0), I(n, !0), requestAnimationFrame(() => W(a)?.querySelector(".on")?.scrollIntoView({ block: "nearest" }));
	}
	function c(e) {
		I(n, !1), t.options[e] && t.options[e].value !== t.value && t.onchange(t.options[e].value), i.querySelector("button")?.focus();
	}
	function l(e) {
		if (!W(n)) {
			[
				"Enter",
				" ",
				"ArrowDown",
				"ArrowUp"
			].includes(e.key) && (e.preventDefault(), s());
			return;
		}
		if (e.key === "Escape") e.preventDefault(), e.stopPropagation(), I(n, !1);
		else if (e.key === "ArrowDown") e.preventDefault(), I(r, Math.min(t.options.length - 1, W(r) + 1), !0);
		else if (e.key === "ArrowUp") e.preventDefault(), I(r, Math.max(0, W(r) - 1), !0);
		else if (e.key === "Enter" || e.key === " ") e.preventDefault(), c(W(r));
		else if (e.key.length === 1) {
			let n = t.options.findIndex((t) => t.label.toLowerCase().startsWith(e.key.toLowerCase()));
			n >= 0 && I(r, n, !0);
		} else return;
		requestAnimationFrame(() => W(a)?.children[W(r)]?.scrollIntoView({ block: "nearest" }));
	}
	function u(e) {
		i.contains(e.relatedTarget) || I(n, !1);
	}
	var d = Ta(), f = R(d), p = z(R(f), !0);
	Oe(2), O(f);
	var m = B(f, 2), h = (e) => {
		var n = wa();
		Z(n, 23, () => t.options, (e) => e.value, (e, n, i) => {
			var a = Ca();
			let o;
			var s = R(a), l = z(s, !0), u = B(s), d = (e) => {
				var t = Sa(), r = z(t, !0);
				V(() => Y(r, W(n).note)), J(e, t);
			};
			X(u, (e) => {
				W(n).note && e(d);
			}), O(a), V(() => {
				$(a, "aria-selected", W(n).value === t.value), o = Q(a, 1, "svelte-ifm9j5", null, o, {
					on: W(i) === W(r),
					cur: W(n).value === t.value
				}), Y(l, W(n).label);
			}), K("mousedown", a, (e) => {
				e.preventDefault(), c(W(i));
			}), K("mousemove", a, () => I(r, W(i), !0)), J(e, a);
		}), O(n), Gi(n, (e) => I(a, e), () => W(a)), J(e, n);
	};
	X(m, (e) => {
		W(n) && e(h);
	}), O(d), Gi(d, (e) => i = e, () => i), V(() => {
		$(f, "id", t.id), $(f, "aria-expanded", W(n)), $(f, "aria-label", t.label), $(f, "title", W(o)?.note), Y(p, W(o)?.label ?? t.value);
	}), K("focusout", d, u), K("click", f, () => W(n) ? I(n, !1) : s()), K("keydown", f, l), J(e, d), Ke();
}
Or([
	"focusout",
	"click",
	"keydown",
	"mousedown",
	"mousemove"
]);
//#endregion
//#region ui/src/lib/icons.ts
var Oa = {
	mic: "<rect x=\"9\" y=\"3\" width=\"6\" height=\"11\" rx=\"3\"/><path d=\"M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7\"/>",
	camera: "<path d=\"M4 8.5A2 2 0 0 1 6 6.5h2l1.5-2h5l1.5 2h2a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z\"/><circle cx=\"12\" cy=\"13\" r=\"3.5\"/>",
	indent: "<path d=\"M11 6h9M11 12h9M11 18h9\"/><path d=\"m4 9 3 3-3 3\"/>",
	outdent: "<path d=\"M11 6h9M11 12h9M11 18h9\"/><path d=\"m7 9-3 3 3 3\"/>",
	brackets: "<path d=\"M7 4H4.5v16H7M10 4H8.5v16H10M17 4h2.5v16H17M14 4h1.5v16H14\"/>",
	"keyboard-down": "<rect x=\"3\" y=\"3.5\" width=\"18\" height=\"11\" rx=\"2\"/><path d=\"M7 7.5h.01M11 7.5h.01M15 7.5h.01M8 11h8\"/><path d=\"m9 18 3 3 3-3\"/>",
	key: "<circle cx=\"7.5\" cy=\"15.5\" r=\"4\"/><path d=\"m10.4 12.6 9.1-9.1M16 7l2.5 2.5M18.5 4.5 21 7\"/>",
	user: "<circle cx=\"12\" cy=\"8\" r=\"4\"/><path d=\"M4.5 20.5a7.5 7.5 0 0 1 15 0\"/>",
	plugin: "<path d=\"M9 3.5v4M15 3.5v4\"/><path d=\"M6 7.5h12v4a6 6 0 0 1-12 0z\"/><path d=\"M12 17.5v3\"/>",
	today: "<rect x=\"3\" y=\"4.5\" width=\"18\" height=\"16.5\" rx=\"2.5\"/><path d=\"M8 2.5v4M16 2.5v4M3 10h18\"/><path d=\"M8.5 15l2.3 2.3L15.5 12.8\"/>",
	home: "<path d=\"M3.5 10.5 12 3.5l8.5 7\"/><path d=\"M5.5 9v10a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V9\"/><path d=\"M10 21v-5.5h4V21\"/>",
	files: "<path d=\"M4 6.5A2.5 2.5 0 0 1 6.5 4h3.3l2 2.2h5.7A2.5 2.5 0 0 1 20 8.7v8.8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5z\"/>",
	search: "<circle cx=\"11\" cy=\"11\" r=\"6.5\"/><path d=\"m20 20-4.3-4.3\"/>",
	lecture: "<path d=\"M2.5 6.5 12 3l9.5 3.5L12 10z\"/><path d=\"M6 8.3v5.2c0 1.4 2.7 3 6 3s6-1.6 6-3V8.3\"/><path d=\"M21.5 6.5v6\"/>",
	command: "<path d=\"M9 6.5V17.5M15 6.5V17.5M6.5 9H17.5M6.5 15H17.5\"/><path d=\"M9 6.5a2.5 2.5 0 1 0-2.5 2.5M15 6.5A2.5 2.5 0 1 1 17.5 9M9 17.5A2.5 2.5 0 1 1 6.5 15M15 17.5a2.5 2.5 0 1 0 2.5-2.5\"/>",
	file: "<path d=\"M14 3H7.5A2.5 2.5 0 0 0 5 5.5v13A2.5 2.5 0 0 0 7.5 21h9a2.5 2.5 0 0 0 2.5-2.5V8z\"/><path d=\"M14 3v5h5\"/>",
	"file-text": "<path d=\"M14 3H7.5A2.5 2.5 0 0 0 5 5.5v13A2.5 2.5 0 0 0 7.5 21h9a2.5 2.5 0 0 0 2.5-2.5V8z\"/><path d=\"M14 3v5h5M9 13h6M9 17h4\"/>",
	"file-plus": "<path d=\"M14 3H7.5A2.5 2.5 0 0 0 5 5.5v13A2.5 2.5 0 0 0 7.5 21h9a2.5 2.5 0 0 0 2.5-2.5V8z\"/><path d=\"M14 3v5h5M9 14h6M12 11v6\"/>",
	"file-code": "<path d=\"M14 3H7.5A2.5 2.5 0 0 0 5 5.5v13A2.5 2.5 0 0 0 7.5 21h9a2.5 2.5 0 0 0 2.5-2.5V8z\"/><path d=\"M14 3v5h5M10 12.5l-2 2 2 2M14 12.5l2 2-2 2\"/>",
	pdf: "<path d=\"M14 3H7.5A2.5 2.5 0 0 0 5 5.5v13A2.5 2.5 0 0 0 7.5 21h9a2.5 2.5 0 0 0 2.5-2.5V8z\"/><path d=\"M14 3v5h5\"/><path d=\"M8.5 17.5c2-1.2 4.5-4.6 4.2-6.6-.3-1.6-2.2-.6-1.4 1.4.9 2.4 3.3 4.4 4.9 4.6\"/>",
	image: "<rect x=\"3\" y=\"3.5\" width=\"18\" height=\"17\" rx=\"2.5\"/><circle cx=\"9\" cy=\"9.5\" r=\"1.8\"/><path d=\"m21 15.5-4.5-4.5L6 20.5\"/>",
	terminal: "<rect x=\"2.5\" y=\"4\" width=\"19\" height=\"16\" rx=\"2.5\"/><path d=\"m7 9.5 3 2.5-3 2.5M12.5 15h4.5\"/>",
	claude: "<path d=\"M12 3.5v4M12 16.5v4M3.5 12h4M16.5 12h4M6 6l2.8 2.8M15.2 15.2 18 18M18 6l-2.8 2.8M8.8 15.2 6 18\"/>",
	globe: "<circle cx=\"12\" cy=\"12\" r=\"8.5\"/><path d=\"M3.5 12h17M12 3.5c2.5 2.6 3.6 5.4 3.6 8.5s-1.1 5.9-3.6 8.5c-2.5-2.6-3.6-5.4-3.6-8.5s1.1-5.9 3.6-8.5z\"/>",
	mail: "<rect x=\"3\" y=\"5\" width=\"18\" height=\"14\" rx=\"2.5\"/><path d=\"m3.5 7 8.5 6 8.5-6\"/>",
	bell: "<path d=\"M6 9.5a6 6 0 0 1 12 0c0 5.5 2.5 7 2.5 7h-17S6 15 6 9.5z\"/><path d=\"M10 20a2 2 0 0 0 4 0\"/>",
	inbox: "<path d=\"M3 13h5l1.5 2.5h5L16 13h5\"/><path d=\"M5.5 5h13L21 13v5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18v-5z\"/>",
	server: "<rect x=\"3.5\" y=\"4\" width=\"17\" height=\"7\" rx=\"2\"/><rect x=\"3.5\" y=\"13\" width=\"17\" height=\"7\" rx=\"2\"/><path d=\"M7.5 7.5h.01M7.5 16.5h.01\"/>",
	folder: "<path d=\"M4 6.5A2.5 2.5 0 0 1 6.5 4h3.3l2 2.2h5.7A2.5 2.5 0 0 1 20 8.7v8.8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5z\"/>",
	"folder-open": "<path d=\"M4 17.5V6.5A2.5 2.5 0 0 1 6.5 4h3.3l2 2.2h5.2A2.5 2.5 0 0 1 19.5 8.7V10\"/><path d=\"M4 17.5 6.3 11.6A2 2 0 0 1 8.2 10.3h12a1.3 1.3 0 0 1 1.2 1.8l-2.2 5.9a3 3 0 0 1-2.8 2H6.5A2.5 2.5 0 0 1 4 17.5z\"/>",
	chevron: "<path d=\"m9.5 6 6 6-6 6\"/>",
	undo: "<path d=\"M9 14 4 9l5-5\"/><path d=\"M4 9h10.5a5.5 5.5 0 0 1 0 11H11\"/>",
	redo: "<path d=\"m15 14 5-5-5-5\"/><path d=\"M20 9H9.5a5.5 5.5 0 0 0 0 11H13\"/>",
	pen: "<path d=\"M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4z\"/><path d=\"m14.5 5.5 3 3\"/>",
	ballpoint: "<path d=\"M18.5 3.5 20.5 5.5 9 17l-3.5 1.5L7 15z\"/><path d=\"m5.5 18.5-2 2\"/>",
	highlighter: "<path d=\"m9 11-5 5v3.5h3.5l5-5\"/><path d=\"m9 11 6.5-6.5a2 2 0 0 1 3 0l1 1a2 2 0 0 1 0 3L13 15z\"/><path d=\"M14 20.5h7\"/>",
	eraser: "<path d=\"m7 21-4.3-4.3a1.5 1.5 0 0 1 0-2.1l9.9-9.9a1.5 1.5 0 0 1 2.1 0l5.6 5.6a1.5 1.5 0 0 1 0 2.1L13 21\"/><path d=\"M7 21h14M5.5 12.5l6 6\"/>",
	pointer: "<path d=\"m4 4 7 17 2.5-7.5L21 11z\"/>",
	hand: "<path d=\"M18 11V6.5a1.5 1.5 0 0 0-3 0V11M15 10.5V4.5a1.5 1.5 0 0 0-3 0v6M12 10.5V5.5a1.5 1.5 0 0 0-3 0V14\"/><path d=\"M18 8.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7h-1.5a7 7 0 0 1-5.4-2.6L3.6 15a1.5 1.5 0 0 1 2.3-1.9L9 16\"/>",
	"external-link": "<path d=\"M14 4h6v6\"/><path d=\"M20 4l-8.5 8.5\"/><path d=\"M18 14v4.5A1.5 1.5 0 0 1 16.5 20h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10\"/>",
	maximize: "<path d=\"M8 3.5H5A1.5 1.5 0 0 0 3.5 5v3M20.5 8V5A1.5 1.5 0 0 0 19 3.5h-3M16 20.5h3a1.5 1.5 0 0 0 1.5-1.5v-3M3.5 16v3A1.5 1.5 0 0 0 5 20.5h3\"/>",
	sliders: "<path d=\"M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0\"/><circle cx=\"16\" cy=\"6\" r=\"2\"/><circle cx=\"10\" cy=\"12\" r=\"2\"/><circle cx=\"18\" cy=\"18\" r=\"2\"/>",
	"arrow-up": "<path d=\"M12 19V5M5.5 11.5 12 5l6.5 6.5\"/>",
	"arrow-down": "<path d=\"M12 5v14M5.5 12.5 12 19l6.5-6.5\"/>",
	"folder-plus": "<path d=\"M3.5 7.5v10a1.5 1.5 0 0 0 1.5 1.5h14a1.5 1.5 0 0 0 1.5-1.5v-8A1.5 1.5 0 0 0 19 8h-7l-2-2.5H5A1.5 1.5 0 0 0 3.5 7v.5\"/><path d=\"M12 11v5M9.5 13.5h5\"/>",
	upload: "<path d=\"M12 15.5V4.5M7 9l5-5 5 5\"/><path d=\"M5 19.5h14\"/>",
	columns: "<rect x=\"3.5\" y=\"4.5\" width=\"17\" height=\"15\" rx=\"1.5\"/><path d=\"M12 4.5v15\"/>",
	download: "<path d=\"M12 4v11M7 10.5l5 5 5-5\"/><path d=\"M5 19.5h14\"/>",
	"arrow-left": "<path d=\"M19 12H5M11 6l-6 6 6 6\"/>",
	"arrow-right": "<path d=\"M5 12h14M13 6l6 6-6 6\"/>",
	error: "<circle cx=\"12\" cy=\"12\" r=\"8.5\"/><path d=\"m9 9 6 6M15 9l-6 6\"/>",
	warning: "<path d=\"M10.3 4.3 2.8 17.5A2 2 0 0 0 4.5 20.5h15a2 2 0 0 0 1.7-3L13.7 4.3a2 2 0 0 0-3.4 0z\"/><path d=\"M12 9.5v4M12 17h.01\"/>",
	pin: "<path d=\"M12 17v4.5\"/><path d=\"M9 3.5h6l-1 5.2 3.5 3.3v2H6.5v-2L10 8.7z\"/>",
	"folder-tree": "<path d=\"M13 4h2.6l1.1 1.4H20a1 1 0 0 1 1 1v2.6a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z\"/><path d=\"M13 14h2.6l1.1 1.4H20a1 1 0 0 1 1 1v2.6a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1V15a1 1 0 0 1 1-1z\"/><path d=\"M4 3v13a2 2 0 0 0 2 2h4M4 6.5a2 2 0 0 0 2 2h4\"/>",
	"move-out": "<path d=\"M4 5v14\"/><path d=\"M20 12H8\"/><path d=\"m14 6 6 6-6 6\"/>",
	"move-in": "<path d=\"M20 5v14\"/><path d=\"M4 12h12\"/><path d=\"m10 6-6 6 6 6\"/>",
	bold: "<path d=\"M7 5h6.5a3.5 3.5 0 0 1 0 7H7z\"/><path d=\"M7 12h7.5a3.5 3.5 0 0 1 0 7H7z\"/>",
	italic: "<path d=\"M10 5h8M6 19h8M14.5 5l-5 14\"/>",
	code: "<path d=\"m9 8-4 4 4 4M15 8l4 4-4 4\"/>",
	heading: "<path d=\"M6 5v14M18 5v14M6 12h12\"/>",
	list: "<path d=\"M10 7h10M10 12h10M10 17h10\"/><circle cx=\"5\" cy=\"7\" r=\".9\"/><circle cx=\"5\" cy=\"12\" r=\".9\"/><circle cx=\"5\" cy=\"17\" r=\".9\"/>",
	"list-ordered": "<path d=\"M11 7h9M11 12h9M11 17h9\"/><path d=\"M4.5 5.5 6 4.8V9.5M4.5 15.2c.4-.5 2.4-.7 2.2.6-.2.9-2.2 1.9-2.2 2.7h2.4\"/>",
	"list-todo": "<rect x=\"3.5\" y=\"4.5\" width=\"6\" height=\"6\" rx=\"1.2\"/><path d=\"m4.8 15.8 1.6 1.6 3-3.2M13 7.5h7.5M13 16h7.5\"/>",
	quote: "<path d=\"M5 18c2.8-1.2 4-3.4 4-6.5V7H5v5h3M14 18c2.8-1.2 4-3.4 4-6.5V7h-4v5h3\"/>",
	"panel-left": "<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2.5\"/><path d=\"M9.5 4v16\"/>",
	close: "<path d=\"M7 7l10 10M17 7 7 17\"/>",
	edit: "<path d=\"M15.5 4.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4z\"/>",
	trash: "<path d=\"M4 6.5h16M9.5 6.5V4.5h5v2\"/><path d=\"M6.5 6.5l1 13a1.5 1.5 0 0 0 1.5 1.5h6a1.5 1.5 0 0 0 1.5-1.5l1-13\"/><path d=\"M10 10.5v6.5M14 10.5v6.5\"/>",
	calendar: "<rect x=\"4\" y=\"5.5\" width=\"16\" height=\"14.5\" rx=\"2\"/><path d=\"M4 10h16M8.5 3.5v4M15.5 3.5v4\"/>",
	flag: "<path d=\"M5.5 21V4.5M5.5 4.5h11l-2.5 4 2.5 4h-11\"/>",
	repeat: "<path d=\"M17 3.5 20 6.5 17 9.5\"/><path d=\"M4 11.5v-1a4 4 0 0 1 4-4h12M7 20.5 4 17.5 7 14.5\"/><path d=\"M20 12.5v1a4 4 0 0 1-4 4H4\"/>",
	"chevrons-up": "<path d=\"m7 11.5 5-5 5 5M7 17.5l5-5 5 5\"/>",
	"chevrons-down": "<path d=\"m7 6.5 5 5 5-5M7 12.5l5 5 5-5\"/>",
	return: "<path d=\"M19 5.5v6a3 3 0 0 1-3 3H5.5\"/><path d=\"m9 10.5-4 4 4 4\"/>",
	hash: "<path d=\"M4 9h16M4 15h16M10 3 8 21M16 3l-2 18\"/>",
	sigma: "<path d=\"M18 7V4.5H6l6 7.5-6 7.5h12V17\"/>",
	check: "<path d=\"m5 12.5 4.5 4.5L19 7.5\"/>",
	circle: "<circle cx=\"12\" cy=\"12\" r=\"7.5\"/>",
	settings: "<circle cx=\"12\" cy=\"12\" r=\"3\"/><path d=\"M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z\"/>",
	git: "<circle cx=\"6\" cy=\"6\" r=\"2.5\"/><circle cx=\"6\" cy=\"18\" r=\"2.5\"/><circle cx=\"18\" cy=\"8\" r=\"2.5\"/><path d=\"M6 8.5v7M18 10.5c0 4-6 3-10.5 6\"/>",
	"panel-bottom": "<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2.5\"/><path d=\"M3 14.5h18\"/>",
	"panel-right": "<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2.5\"/><path d=\"M14.5 4v16\"/>",
	outline: "<path d=\"M4 6h16M8 11h12M8 16h12M4 11h.01M4 16h.01\"/>",
	film: "<rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"2\"/><path d=\"M7 3v18M17 3v18M3 12h18M3 7.5h4M3 16.5h4M17 7.5h4M17 16.5h4\"/>",
	headphones: "<path d=\"M3 18v-6a9 9 0 0 1 18 0v6\"/><path d=\"M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z\"/>",
	library: "<path d=\"M5 4.5h3.5v15H5zM10.5 4.5H14v15h-3.5z\"/><path d=\"m16 5.2 3.3-.9 3.2 14.6-3.3.9z\"/>",
	scissors: "<circle cx=\"6\" cy=\"6\" r=\"2.6\"/><circle cx=\"6\" cy=\"18\" r=\"2.6\"/><path d=\"M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12\"/>",
	clipboard: "<rect x=\"5\" y=\"5\" width=\"14\" height=\"16\" rx=\"2\"/><rect x=\"9\" y=\"3\" width=\"6\" height=\"4\" rx=\"1\"/>",
	"select-all": "<path d=\"M5 3a2 2 0 0 0-2 2M19 3a2 2 0 0 1 2 2M21 19a2 2 0 0 1-2 2M5 21a2 2 0 0 1-2-2M9 3h1M9 21h1M14 3h1M14 21h1M3 9v1M21 9v1M3 14v1M21 14v1\"/><rect x=\"8\" y=\"8\" width=\"8\" height=\"8\" rx=\"1\"/>",
	copy: "<rect x=\"8.5\" y=\"8.5\" width=\"11.5\" height=\"11.5\" rx=\"2.2\"/><path d=\"M15.5 8.5V6A2 2 0 0 0 13.5 4h-7.5A2 2 0 0 0 4 6v7.5a2 2 0 0 0 2 2h2.5\"/>",
	graph: "<circle cx=\"6\" cy=\"6\" r=\"2.2\"/><circle cx=\"18\" cy=\"7.5\" r=\"2.2\"/><circle cx=\"12\" cy=\"18\" r=\"2.2\"/><path d=\"M8.2 6.4l7.6.9M7.1 8l3.8 7.9M16.9 9.5l-3.8 6.6\"/>",
	link: "<path d=\"M10 14a4.5 4.5 0 0 0 6.4 0l3-3A4.5 4.5 0 0 0 13 4.6l-1 1\"/><path d=\"M14 10a4.5 4.5 0 0 0-6.4 0l-3 3A4.5 4.5 0 0 0 11 19.4l1-1\"/>",
	grid: "<rect x=\"4\" y=\"4\" width=\"6.5\" height=\"6.5\" rx=\"1.5\"/><rect x=\"13.5\" y=\"4\" width=\"6.5\" height=\"6.5\" rx=\"1.5\"/><rect x=\"4\" y=\"13.5\" width=\"6.5\" height=\"6.5\" rx=\"1.5\"/><rect x=\"13.5\" y=\"13.5\" width=\"6.5\" height=\"6.5\" rx=\"1.5\"/>",
	rows: "<path d=\"M8.5 6h11.5M8.5 12h11.5M8.5 18h11.5\"/><circle cx=\"4.5\" cy=\"6\" r=\".9\"/><circle cx=\"4.5\" cy=\"12\" r=\".9\"/><circle cx=\"4.5\" cy=\"18\" r=\".9\"/>",
	table: "<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2.5\"/><path d=\"M3 9.5h18M3 15h18M9.5 9.5V20\"/>",
	chart: "<path d=\"M3.5 3.5v17h17\"/><path d=\"m7 15 4-5 3.5 3L20 6.5\"/>",
	"chevron-down": "<path d=\"m6 9 6 6 6-6\"/>",
	commit: "<circle cx=\"12\" cy=\"12\" r=\"3.5\"/><path d=\"M3 12h5.5M15.5 12H21\"/>",
	clock: "<circle cx=\"12\" cy=\"12\" r=\"8.5\"/><path d=\"M12 7.5V12l3 2\"/>",
	sun: "<circle cx=\"12\" cy=\"12\" r=\"4\"/><path d=\"M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4\"/>",
	eye: "<path d=\"M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/>",
	moon: "<path d=\"M20 14.5A8.5 8.5 0 1 1 9.5 4a6.6 6.6 0 0 0 10.5 10.5z\"/>",
	plus: "<path d=\"M12 5v14M5 12h14\"/>",
	minus: "<path d=\"M5 12h14\"/>",
	more: "<circle cx=\"12\" cy=\"5.5\" r=\"0.9\"/><circle cx=\"12\" cy=\"12\" r=\"0.9\"/><circle cx=\"12\" cy=\"18.5\" r=\"0.9\"/>",
	refresh: "<path d=\"M20 11.5A8 8 0 0 0 6 6.6L4 8.5M4 4v4.5h4.5M4 12.5A8 8 0 0 0 18 17.4l2-1.9M20 20v-4.5h-4.5\"/>",
	zoom: "<circle cx=\"11\" cy=\"11\" r=\"6.5\"/><path d=\"m20 20-4.3-4.3M8.5 11h5M11 8.5v5\"/>",
	contents: "<path d=\"M9 6h11M9 12h11M9 18h11\"/><circle cx=\"4.5\" cy=\"6\" r=\"1\"/><circle cx=\"4.5\" cy=\"12\" r=\"1\"/><circle cx=\"4.5\" cy=\"18\" r=\"1\"/>",
	pages: "<rect x=\"7\" y=\"3\" width=\"13\" height=\"15\" rx=\"2\"/><path d=\"M4 7v11.5A2.5 2.5 0 0 0 6.5 21H16\"/>",
	bookmark: "<path d=\"M18 21l-6-4-6 4V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2z\"/>",
	notes: "<path d=\"M16 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8z\"/><path d=\"M15 3v4a2 2 0 0 0 2 2h4M7.5 13h7M7.5 17h4\"/>",
	text: "<path d=\"M6 4h12\"/><path d=\"M12 4v16\"/>",
	underline: "<path d=\"M6.5 4v6a5.5 5.5 0 0 0 11 0V4\"/><path d=\"M4.5 20.5h15\"/>",
	strike: "<path d=\"M16 5.5c-.8-1.3-2.3-2-4.2-2-2.6 0-4.3 1.4-4.3 3.3 0 1.4.8 2.4 2.5 3.2\"/><path d=\"M8 17.5c.8 1.6 2.3 2.5 4.3 2.5 2.7 0 4.5-1.5 4.5-3.6 0-.9-.3-1.7-1-2.4\"/><path d=\"M3.5 12h17\"/>",
	sticky: "<path d=\"M15.5 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8.5z\"/><path d=\"M15 3v6h6\"/>",
	crop: "<path d=\"M6 2.5V16a2 2 0 0 0 2 2h13.5\"/><path d=\"M18 21.5V8a2 2 0 0 0-2-2H2.5\"/>",
	stamp: "<path d=\"m12 2.5 2.9 5.9 6.6 1-4.8 4.6 1.1 6.5L12 17.4l-5.8 3.1 1.1-6.5-4.8-4.6 6.6-1z\"/>"
}, ka = (e) => Object.hasOwn(Oa, e);
function Aa(e, t = 16) {
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${t}" height="${t}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${Oa[e]}</svg>`;
}
//#endregion
//#region ui/src/components/Icon.svelte
var ja = /* @__PURE__ */ q("<span class=\"icon svelte-1yrfdk4\"></span>"), Ma = {
	hash: "svelte-1yrfdk4",
	code: "\n  /* sized by the interface's scale (Settings → font size, a tab's zoom), as the text beside it */.icon.svelte-1yrfdk4 {display:inline-flex;align-items:center;justify-content:center;flex:none;line-height:0;}.icon.svelte-1yrfdk4 svg {width:100%;height:100%;}"
};
function Na(e, t) {
	Ge(t, !0), ai(e, Ma);
	let n = Ji(t, "size", 3, 16);
	var r = ja();
	let i;
	ii(r, () => Aa(t.name, n()), !0), O(r), V(() => i = _i(r, "", i, {
		width: `calc(${n() ?? ""}px * var(--ui-scale, 1))`,
		height: `calc(${n() ?? ""}px * var(--ui-scale, 1))`
	})), J(e, r), Ke();
}
//#endregion
//#region plugins/beta/catalog/ui/src/Icon.svelte
function Pa(e, t) {
	Ge(t, !0);
	let n = Ji(t, "size", 3, 16);
	{
		let r = /* @__PURE__ */ N(() => ka(t.name) ? t.name : "library");
		Na(e, {
			get name() {
				return W(r);
			},
			get size() {
				return n();
			}
		});
	}
	Ke();
}
//#endregion
//#region plugins/beta/catalog/ui/src/LibraryCover.svelte
var Fa = /* @__PURE__ */ q("<img alt=\"\"/>"), Ia = /* @__PURE__ */ q("<div aria-hidden=\"true\"> </div>"), La = /* @__PURE__ */ q("<div><!></div>"), Ra = {
	hash: "svelte-enia8e",
	code: ".cover.svelte-enia8e {display:block;width:100%;aspect-ratio:2 / 3;object-fit:cover;border-radius:2px 6px 6px 2px;background:var(--bg-alt);box-shadow:var(--shadow-sm);}.cover.big.svelte-enia8e {aspect-ratio:auto;max-height:280px;width:auto;max-width:100%;margin-bottom:10px;}.tile.svelte-enia8e {--cloth: #235d4c;--ring: #789d82;display:grid;place-items:center;color:#fffaf0;font:500 2.4em var(--journal-serif, Georgia, serif);background:var(--journal-binding, linear-gradient(90deg, #0003, transparent 9%)),\n      radial-gradient(circle at 54% 50%, transparent 28%, var(--ring) 29% 30%, transparent 31% 35%, var(--ring) 36% 37%, transparent 38%),\n      var(--cloth);}.tile[data-design=\"1\"].svelte-enia8e {--cloth: #304d80;--ring: #91a1c3;}.tile[data-design=\"2\"].svelte-enia8e {--cloth: #913e2e;--ring: #dfab83;}.tile[data-design=\"3\"].svelte-enia8e {--cloth: #4a5441;--ring: #aab082;}\n  /* the panel's: a tile its column's width while the picture is missing or on its way, not a blank column */.tile.big.svelte-enia8e {aspect-ratio:2 / 3;width:100%;max-height:240px;font-size:3em;}.wrap.svelte-enia8e {width:100%;min-height:1px;}html.eink .cover.svelte-enia8e {outline:1px solid var(--border);outline-offset:-1px;box-shadow:none;}html.eink .tile.svelte-enia8e {background:var(--accent-soft);color:var(--text);}"
};
function za(e, t) {
	Ge(t, !0), ai(e, Ra);
	let n = Ji(t, "big", 3, !1), r = /* @__PURE__ */ F(null), i = /* @__PURE__ */ F(void 0);
	async function a(e) {
		let r = typeof e == "function" ? await e() : e;
		return r ? /^(https?:|data:|blob:)/i.test(r) ? r : t.kandinsky.thumbUrl(r.replace(/^!?\[\[|\]\]$/g, "").split("|")[0], n() ? 520 : 260) : null;
	}
	yn(() => {
		let e = t.cover, n = W(i);
		if (!n) return;
		let o = !0;
		I(r, null);
		let s = new IntersectionObserver((t) => {
			t.some((e) => e.isIntersecting) && (s.disconnect(), a(e).then((e) => {
				o && I(r, e, !0);
			}, () => {}));
		}, { rootMargin: "400px" });
		return s.observe(n), () => {
			o = !1, s.disconnect();
		};
	});
	let o = /* @__PURE__ */ N(() => t.title.replace(/[^\p{L}\p{N}]/gu, "").charAt(0).toUpperCase() || "?"), s = /* @__PURE__ */ N(() => [...t.title].reduce((e, t) => (e * 31 + t.charCodeAt(0)) % 360, 7) % 4);
	var c = La();
	let l;
	var u = R(c), d = (e) => {
		var t = Fa();
		let i;
		V(() => {
			i = Q(t, 1, "cover svelte-enia8e", null, i, { big: n() }), $(t, "src", W(r));
		}), J(e, t);
	}, f = (e) => {
		var t = Ia();
		let r;
		var i = z(t, !0);
		V(() => {
			r = Q(t, 1, "cover tile svelte-enia8e", null, r, { big: n() }), $(t, "data-design", W(s)), Y(i, W(o));
		}), J(e, t);
	};
	X(u, (e) => {
		W(r) ? e(d) : e(f, -1);
	}), O(c), Gi(c, (e) => I(i, e), () => W(i)), V(() => l = Q(c, 1, "wrap svelte-enia8e", null, l, { big: n() })), J(e, c), Ke();
}
//#endregion
//#region plugins/beta/catalog/ui/src/Library.svelte
var Ba = /* @__PURE__ */ q("<button><!> </button>"), Va = /* @__PURE__ */ q("<span class=\"svelte-7gk24t\"> </span>"), Ha = /* @__PURE__ */ q("<button><!><span class=\"svelte-7gk24t\"> </span></button>"), Ua = /* @__PURE__ */ q("<details class=\"disclosure svelte-7gk24t\"><summary class=\"btn svelte-7gk24t\"><!><!></summary> <div class=\"action-list svelte-7gk24t\" role=\"group\"></div></details>"), Wa = /* @__PURE__ */ q("<div class=\"drop-hint svelte-7gk24t\"> </div>"), Ga = /* @__PURE__ */ q("<button class=\"btn home svelte-7gk24t\"> <!></button>"), Ka = /* @__PURE__ */ q("<button role=\"radio\"> </button>"), qa = /* @__PURE__ */ q("<div class=\"seg svelte-7gk24t\" role=\"radiogroup\" aria-label=\"Layout\"></div>"), Ja = /* @__PURE__ */ q("<div class=\"view-controls svelte-7gk24t\"><!> <!></div>"), Ya = /* @__PURE__ */ q("<form class=\"add svelte-7gk24t\"><input spellcheck=\"false\" class=\"svelte-7gk24t\"/> <button class=\"btn primary svelte-7gk24t\"> </button></form>"), Xa = /* @__PURE__ */ q("<button> <span class=\"c svelte-7gk24t\"> </span></button>"), Za = /* @__PURE__ */ q("<div class=\"types svelte-7gk24t\" role=\"toolbar\" aria-label=\"Type\"><button>All <span class=\"c svelte-7gk24t\"> </span></button> <!></div>"), Qa = /* @__PURE__ */ q("<button class=\"btn primary svelte-7gk24t\"> </button>"), $a = /* @__PURE__ */ q("<p class=\"muted pad svelte-7gk24t\"> <!></p>"), eo = /* @__PURE__ */ q("<span class=\"bar svelte-7gk24t\"></span>"), to = /* @__PURE__ */ q("<button class=\"go svelte-7gk24t\"><!> <span class=\"reading svelte-7gk24t\"><span class=\"t svelte-7gk24t\"></span> <!></span></button>"), no = /* @__PURE__ */ q("<section class=\"continue svelte-7gk24t\" aria-label=\"Continue\"><h2 class=\"svelte-7gk24t\">Continue</h2> <div class=\"strip svelte-7gk24t\"></div></section>"), ro = /* @__PURE__ */ q("<button class=\"twisty svelte-7gk24t\"><!></button>"), io = /* @__PURE__ */ q("<span class=\"twisty svelte-7gk24t\"></span>"), ao = /* @__PURE__ */ q("<div class=\"tree-row svelte-7gk24t\"><!> <button><!><span class=\"n svelte-7gk24t\"> </span><span class=\"c svelte-7gk24t\"> </span></button></div>"), oo = /* @__PURE__ */ q("<button><!><span class=\"n svelte-7gk24t\"> </span><span class=\"c svelte-7gk24t\"> </span></button>"), so = /* @__PURE__ */ q("<h4 class=\"svelte-7gk24t\"> </h4> <!>", 1), co = /* @__PURE__ */ q("<button><span class=\"hash svelte-7gk24t\">#</span><span class=\"n svelte-7gk24t\"> </span><span class=\"c svelte-7gk24t\"> </span></button>"), lo = /* @__PURE__ */ q("<button class=\"h4 svelte-7gk24t\"><!>Tags <span class=\"c svelte-7gk24t\"> </span></button> <!>", 1), uo = /* @__PURE__ */ q("<nav class=\"side svelte-7gk24t\"><button><!><span class=\"n svelte-7gk24t\"> </span><span class=\"c svelte-7gk24t\"> </span></button> <!> <!></nav>"), fo = /* @__PURE__ */ q("<th scope=\"col\"><button type=\"button\" class=\"th-btn svelte-7gk24t\"><span class=\"svelte-7gk24t\"> </span><span class=\"sort-ind svelte-7gk24t\" aria-hidden=\"true\"> </span></button></th>"), po = /* @__PURE__ */ q("<td class=\"c-title svelte-7gk24t\"><button type=\"button\" class=\"row-focus svelte-7gk24t\"><span class=\"t svelte-7gk24t\"></span></button></td>"), mo = /* @__PURE__ */ q("<span class=\"flag green svelte-7gk24t\">PDF</span>"), ho = /* @__PURE__ */ q("<span class=\"flag red svelte-7gk24t\">no PDF</span>"), go = /* @__PURE__ */ q("<span class=\"muted\">—</span>"), _o = /* @__PURE__ */ q("<td class=\"c-pdf svelte-7gk24t\"><!></td>"), vo = /* @__PURE__ */ q("<td> </td>"), yo = /* @__PURE__ */ q("<tr></tr>"), bo = /* @__PURE__ */ q("<div class=\"sr-only svelte-7gk24t\" role=\"status\"> </div> <table class=\"zot-table svelte-7gk24t\"><caption class=\"sr-only svelte-7gk24t\"> </caption><thead class=\"svelte-7gk24t\"><tr></tr></thead><tbody></tbody></table>", 1), xo = /* @__PURE__ */ q("<button class=\"btn from-home svelte-7gk24t\"> <!></button>"), So = /* @__PURE__ */ q("<div class=\"from-head svelte-7gk24t\" role=\"heading\" aria-level=\"3\"><!><span class=\"fh svelte-7gk24t\"> </span> <span class=\"fc svelte-7gk24t\"> </span> <!></div>"), Co = /* @__PURE__ */ q("<span class=\"m svelte-7gk24t\"> </span>"), wo = /* @__PURE__ */ q("<button><!> <!> <span class=\"t svelte-7gk24t\"></span> <!></button>"), To = /* @__PURE__ */ q("<span> </span>"), Eo = /* @__PURE__ */ q("<span class=\"flags svelte-7gk24t\"></span>"), Do = /* @__PURE__ */ q("<button><span class=\"t svelte-7gk24t\"></span> <!> <!> <!></button>"), Oo = /* @__PURE__ */ q("<!> <!>", 1), ko = /* @__PURE__ */ q("<div class=\"empty-actions svelte-7gk24t\"><!> <!></div>"), Ao = /* @__PURE__ */ q("<div class=\"empty-state pad none svelte-7gk24t\"><p class=\"muted svelte-7gk24t\"> </p> <!></div>"), jo = /* @__PURE__ */ q("<li class=\"svelte-7gk24t\"></li>"), Mo = /* @__PURE__ */ q("<li class=\"muted svelte-7gk24t\"> </li>"), No = /* @__PURE__ */ q("<aside class=\"detail many svelte-7gk24t\" aria-label=\"Picked\"><div class=\"kind svelte-7gk24t\"> </div> <ul class=\"picked svelte-7gk24t\"><!><!></ul> <div class=\"actions svelte-7gk24t\"><!><button class=\"btn svelte-7gk24t\">Clear</button></div></aside>"), Po = /* @__PURE__ */ q("<button class=\"scrim svelte-7gk24t\" aria-label=\"Close\"></button>"), Fo = /* @__PURE__ */ q("<button class=\"close icon-btn svelte-7gk24t\" aria-label=\"Close\" title=\"Close\"><!></button>"), Io = /* @__PURE__ */ q("<span class=\"hint svelte-7gk24t\"> </span>"), Lo = /* @__PURE__ */ q("<textarea class=\"svelte-7gk24t\"></textarea>"), Ro = /* @__PURE__ */ q("<input class=\"svelte-7gk24t\"/>"), zo = /* @__PURE__ */ q("<label> <!> <!></label>"), Bo = /* @__PURE__ */ q("<form class=\"edit svelte-7gk24t\"><!> <div class=\"actions svelte-7gk24t\"><button class=\"btn primary svelte-7gk24t\">Save</button><button type=\"button\" class=\"btn svelte-7gk24t\">Cancel</button></div></form>"), Vo = /* @__PURE__ */ q("<div class=\"kind svelte-7gk24t\"> </div>"), Ho = /* @__PURE__ */ q("<p> </p>"), Uo = /* @__PURE__ */ q("<div class=\"facts-pic svelte-7gk24t\"><!></div>"), Wo = /* @__PURE__ */ q("<dt class=\"svelte-7gk24t\"> </dt><dd class=\"svelte-7gk24t\"> </dd>", 1), Go = /* @__PURE__ */ q("<dl class=\"svelte-7gk24t\"></dl>"), Ko = /* @__PURE__ */ q("<div><!> <!></div>"), qo = /* @__PURE__ */ q("<div class=\"choice svelte-7gk24t\" role=\"radiogroup\"><span class=\"svelte-7gk24t\"> </span> <!></div>"), Jo = /* @__PURE__ */ q("<a target=\"_blank\" rel=\"noreferrer\" class=\"svelte-7gk24t\"><!> </a>"), Yo = /* @__PURE__ */ q("<div class=\"links svelte-7gk24t\"></div>"), Xo = /* @__PURE__ */ q("<button class=\"tag coll svelte-7gk24t\"><!> </button>"), Zo = /* @__PURE__ */ q("<button class=\"tag svelte-7gk24t\"> </button>"), Qo = /* @__PURE__ */ q("<div class=\"tags svelte-7gk24t\"><!> <!></div>"), $o = /* @__PURE__ */ q("<h3 class=\"svelte-7gk24t\"> </h3><p class=\"abstract svelte-7gk24t\"> </p>", 1), es = /* @__PURE__ */ q("<h3 class=\"svelte-7gk24t\">Your notes</h3><p class=\"abstract own svelte-7gk24t\"> </p><button class=\"kandinsky-btn more-notes svelte-7gk24t\">Open the notes</button>", 1), ts = /* @__PURE__ */ q("<div></div>"), ns = /* @__PURE__ */ q("<div class=\"links-bar svelte-7gk24t\"><!></div>"), rs = /* @__PURE__ */ q("<!> <aside class=\"detail svelte-7gk24t\"><!> <!> <!> <h2 class=\"svelte-7gk24t\"></h2> <!> <div class=\"actions svelte-7gk24t\"><!> <!></div> <!> <!> <!> <!> <!> <!> <!></aside>", 1), is = /* @__PURE__ */ q("<aside class=\"detail none svelte-7gk24t\" aria-label=\"Details\"><p> <span class=\"keys-only\"><br/>↑ ↓ move, Enter opens.</span></p></aside>"), as = /* @__PURE__ */ q("<div tabindex=\"0\" role=\"application\"><!> <header class=\"svelte-7gk24t\"><div class=\"masthead svelte-7gk24t\"><div class=\"svelte-7gk24t\"><h1 class=\"svelte-7gk24t\"> </h1> <span class=\"count svelte-7gk24t\"> </span></div> <div class=\"source-actions svelte-7gk24t\"><!> <!> <!></div></div> <div class=\"browse svelte-7gk24t\"><label class=\"search svelte-7gk24t\"><!> <input spellcheck=\"false\" class=\"svelte-7gk24t\"/></label> <!></div> <!></header> <!> <!> <!> <div><!> <div><!></div> <!></div></div>"), os = {
	hash: "svelte-7gk24t",
	code: ".library.svelte-7gk24t {--library-green: var(--journal-green, var(--accent));--library-ink: var(--journal-ink, var(--heading, var(--text)));--library-wash: var(--journal-wash, var(--accent-soft, var(--bg-hover)));--library-serif: var(--journal-serif, Georgia, serif);--library-gutter: clamp(14px, 3.5%, 44px);height:100%;display:flex;flex-direction:column;background:var(--bg);outline:none;position:relative;min-width:0;}.library.dragging.svelte-7gk24t {box-shadow:inset 0 0 0 2px var(--library-green);}.drop-hint.svelte-7gk24t {position:absolute;inset:0;z-index:5;display:grid;place-items:center;pointer-events:none;background:color-mix(in srgb, var(--bg) 70%, transparent);color:var(--library-green);font-size:calc(16px * var(--ui-scale, 1));font-weight:600;}header.svelte-7gk24t {display:grid;gap:14px;padding:20px var(--library-gutter) 16px;}.masthead.svelte-7gk24t, .browse.svelte-7gk24t, .view-controls.svelte-7gk24t, .source-actions.svelte-7gk24t {display:flex;align-items:center;gap:8px;flex-wrap:wrap;}.masthead.svelte-7gk24t {align-items:flex-start;justify-content:space-between;gap:8px 18px;}.masthead.svelte-7gk24t > div:where(.svelte-7gk24t):first-child {min-width:0;}.source-actions.svelte-7gk24t {justify-content:flex-end;align-self:center;}h1.svelte-7gk24t {margin:0;font:500 calc(39px * var(--ui-scale, 1))/1.12 var(--library-serif);letter-spacing:-.035em;color:var(--library-ink);overflow-wrap:anywhere;}.count.svelte-7gk24t {display:block;margin-top:3px;font-size:calc(12px * var(--ui-scale, 1));color:var(--text-muted);}input.svelte-7gk24t {font:inherit;font-size:calc(13px * var(--ui-scale, 1));color:var(--text);background:var(--bg-elev);border:1px solid var(--border-strong);border-radius:var(--radius-sm);padding:6px 9px;}input.svelte-7gk24t:focus {outline:none;border-color:var(--library-green);}.search.svelte-7gk24t {flex:1 1 180px;display:flex;align-items:center;gap:8px;min-width:0;padding-inline:10px 4px;background:var(--bg);border:1px solid var(--border-strong);border-radius:var(--radius-lg, 8px);color:var(--text-muted);}.search.svelte-7gk24t:focus-within {border-color:var(--library-green);}.search.svelte-7gk24t input:where(.svelte-7gk24t) {flex:1;min-width:0;border:0;background:transparent;padding-left:0;}.view-controls.svelte-7gk24t {justify-content:flex-end;}.view-controls.svelte-7gk24t .select {min-width:0;}.view-controls.svelte-7gk24t .trigger {background:transparent;border-color:transparent;}.add.svelte-7gk24t {display:flex;max-width:440px;gap:6px;}.add.svelte-7gk24t input:where(.svelte-7gk24t) {flex:1;min-width:0;}.seg.svelte-7gk24t {display:inline-flex;gap:1px;border-radius:var(--radius-lg, 8px);padding:2px;background:var(--bg-alt);}.seg.svelte-7gk24t button:where(.svelte-7gk24t) {padding:4px 9px;border-radius:var(--radius-sm, 4px);color:var(--text-muted);}.seg.svelte-7gk24t button:where(.svelte-7gk24t):hover {color:var(--text);}.seg.svelte-7gk24t button.on:where(.svelte-7gk24t) {background:var(--library-wash);color:var(--library-green);font-weight:600;}.btn.svelte-7gk24t {display:inline-flex;gap:6px;align-items:center;flex-shrink:0;border:1px solid transparent;}.btn.svelte-7gk24t:hover:enabled {background:var(--bg-hover);}.btn.primary.svelte-7gk24t {color:var(--bg);background:var(--library-green);}.btn.primary.svelte-7gk24t:hover:enabled {background:var(--library-green);filter:brightness(.92);}.btn.svelte-7gk24t:disabled {opacity:.45;cursor:default;}.btn.danger.svelte-7gk24t {color:var(--red);}.disclosure.svelte-7gk24t {position:relative;}.disclosure.svelte-7gk24t summary:where(.svelte-7gk24t) {list-style:none;cursor:pointer;}.disclosure.svelte-7gk24t summary:where(.svelte-7gk24t)::-webkit-details-marker {display:none;}.disclosure.svelte-7gk24t summary:where(.svelte-7gk24t):hover, .disclosure[open].svelte-7gk24t summary:where(.svelte-7gk24t) {background:var(--library-wash);color:var(--library-green);}.action-list.svelte-7gk24t {position:absolute;z-index:4;inset:calc(100% + 3px) 0 auto auto;width:max-content;max-width:min(250px, 80vw);max-height:min(320px, 48vh);overflow:auto;display:grid;gap:2px;padding:5px;background:var(--bg-elev);border:1px solid var(--border-strong);border-radius:var(--radius-lg, 8px);box-shadow:var(--shadow-pop);}.disclosure.svelte-7gk24t:not([open]) .action-list:where(.svelte-7gk24t) {display:none;}.action-list.svelte-7gk24t button:where(.svelte-7gk24t) {width:100%;height:auto;min-height:calc(30px * var(--ui-scale, 1));white-space:normal;text-align:left;padding:5px 8px;}.detail.svelte-7gk24t .actions:where(.svelte-7gk24t) {position:relative;}.detail.svelte-7gk24t .disclosure:where(.svelte-7gk24t) {position:static;}.detail.svelte-7gk24t .action-list:where(.svelte-7gk24t) {inset-inline:0 auto;max-width:min(235px, 100%);}html.phone .disclosure.svelte-7gk24t summary:where(.svelte-7gk24t), html.phone .action-list.svelte-7gk24t button:where(.svelte-7gk24t) {min-height:40px;}.types.svelte-7gk24t {display:flex;gap:6px;flex-wrap:wrap;padding:0 var(--library-gutter) 12px;}.chip.svelte-7gk24t {display:inline-flex;align-items:center;gap:6px;min-height:calc(28px * var(--ui-scale, 1));padding:3px 10px;border-radius:999px;border:1px solid transparent;color:var(--text-muted);font-size:calc(12.5px * var(--ui-scale, 1));}.chip.svelte-7gk24t:hover {background:var(--bg-hover);color:var(--text);}.chip.on.svelte-7gk24t {background:var(--library-wash);color:var(--library-green);}.chip.svelte-7gk24t .c:where(.svelte-7gk24t) {font-variant-numeric:tabular-nums;}.chip.on.svelte-7gk24t .c:where(.svelte-7gk24t) {color:inherit;}.edit.svelte-7gk24t {display:grid;grid-template-columns:1fr 2fr;gap:8px;margin:0 0 14px;padding:12px;border:1px solid var(--border-strong);border-radius:var(--radius-sm);background:var(--bg-alt);}.edit.svelte-7gk24t label:where(.svelte-7gk24t) {grid-column:1 / -1;display:flex;flex-direction:column;gap:3px;color:var(--text-muted);font-size:calc(12px * var(--ui-scale, 1));}.edit.svelte-7gk24t label.half:where(.svelte-7gk24t) {grid-column:auto;}.edit.svelte-7gk24t .actions:where(.svelte-7gk24t) {grid-column:1 / -1;}.edit.svelte-7gk24t textarea:where(.svelte-7gk24t) {font:inherit;font-size:calc(13px * var(--ui-scale, 1));color:var(--text);background:var(--bg-elev);border:1px solid var(--border-strong);border-radius:var(--radius-sm);padding:5px 9px;resize:vertical;}.hint.svelte-7gk24t {color:var(--text-faint);font-weight:400;}.body.svelte-7gk24t {flex:1;min-height:0;display:grid;grid-template-columns:minmax(132px, 18%) minmax(0, 1fr) clamp(238px, 34%, 400px);border-top:1px solid var(--border);}.body.bare.svelte-7gk24t {grid-template-columns:minmax(0, 1fr) clamp(238px, 36%, 420px);}.list.empty-list.svelte-7gk24t {grid-column:span 2;} /* nothing to list: its words get the detail's column too */.detail.none.svelte-7gk24t {display:grid;place-content:center;text-align:center;color:var(--text-faint);}.side.svelte-7gk24t {overflow:auto;padding:14px 10px 18px;background:color-mix(in srgb, var(--library-wash) 48%, var(--bg));display:flex;flex-direction:column;gap:1px;}.side.svelte-7gk24t h4:where(.svelte-7gk24t), .side.svelte-7gk24t .h4:where(.svelte-7gk24t) {display:flex;align-items:center;gap:4px;margin:12px 8px 4px;padding:0;font-size:calc(10.5px * var(--ui-scale, 1));font-weight:600;text-transform:uppercase;letter-spacing:.07em;color:var(--text-muted);text-align:left;}.side.svelte-7gk24t .h4:where(.svelte-7gk24t):hover {color:var(--text);}.item.svelte-7gk24t {display:flex;align-items:center;gap:7px;width:100%;padding:8px;border-radius:var(--radius-lg, 8px);color:var(--text);text-align:left;font-size:calc(12.5px * var(--ui-scale, 1));}.item.svelte-7gk24t:hover {background:var(--bg-hover);}.item.on.svelte-7gk24t {background:var(--library-wash);color:var(--library-green);}.item.drop.svelte-7gk24t {outline:2px dashed var(--library-green);outline-offset:-2px;background:var(--library-wash);}.item.svelte-7gk24t .n:where(.svelte-7gk24t) {flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}.c.svelte-7gk24t {color:var(--text-faint);font-size:.85em;font-variant-numeric:tabular-nums;}.hash.svelte-7gk24t {color:var(--text-faint);width:14px;text-align:center;}.tagitem.svelte-7gk24t {color:var(--text-muted);}.tag.coll.svelte-7gk24t {display:inline-flex;gap:4px;align-items:center;color:var(--text);}.list.svelte-7gk24t {overflow:hidden auto; /* the grid wraps: a horizontal offset only ever hid the first column */padding:6px clamp(8px, 2%, 22px);position:relative;min-width:0;user-select:none;-webkit-user-select:none;}.list.svelte-7gk24t .marquee {position:absolute;z-index:2;pointer-events:none;border:1px solid var(--library-green);background:color-mix(in srgb, var(--library-green) 12%, transparent);border-radius:2px;}.tree-row.svelte-7gk24t {display:flex;align-items:center;min-width:0;}.tree-row.svelte-7gk24t .item:where(.svelte-7gk24t) {flex:1;min-width:0;}.twisty.svelte-7gk24t {flex:none;width:16px;height:22px;display:grid;place-items:center;color:var(--text-faint);padding:0;}.twisty.svelte-7gk24t:hover {color:var(--text);}.picked.svelte-7gk24t {margin:8px 0 12px;padding-left:18px;font-size:.9em;color:var(--text-muted);}.picked.svelte-7gk24t li:where(.svelte-7gk24t) {overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}.list.covers.svelte-7gk24t {display:grid;grid-template-columns:repeat(auto-fill, minmax(min(126px, 100%), 1fr));gap:16px 14px;align-content:start;padding:14px;}.sr-only.svelte-7gk24t {position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0;}.list.table-mode.svelte-7gk24t {padding:0;overflow:auto;}.zot-table.svelte-7gk24t {width:100%;min-width:570px;border-collapse:collapse;table-layout:fixed;font-size:calc(12.5px * var(--ui-scale, 1));}.zot-table.svelte-7gk24t thead:where(.svelte-7gk24t) th:where(.svelte-7gk24t) {position:sticky;top:0;z-index:1;background:var(--bg);border-bottom:1px solid var(--border-strong);padding:0;text-align:left;font-weight:600;color:var(--text-muted);}.th-btn.svelte-7gk24t {width:100%;display:flex;align-items:center;gap:4px;padding:7px 8px;text-align:left;font:inherit;font-size:calc(11.5px * var(--ui-scale, 1));color:inherit;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}.th-btn.svelte-7gk24t:hover {background:var(--bg-hover);color:var(--text);}.sort-ind.svelte-7gk24t {color:var(--library-green);flex:none;}.col-title.svelte-7gk24t {width:28%;}.col-author.svelte-7gk24t {width:17%;}.col-subtitle.svelte-7gk24t {width:24%;}.col-year.svelte-7gk24t {width:56px;}.col-venue.svelte-7gk24t {width:16%;}.col-publisher.svelte-7gk24t {width:14%;}.col-citekey.svelte-7gk24t {width:12%;font-family:var(--font-mono);}.col-kind.svelte-7gk24t, .col-type.svelte-7gk24t {width:10%;}.col-added.svelte-7gk24t {width:88px;}.col-pdf.svelte-7gk24t {width:54px;}.trow.svelte-7gk24t {cursor:pointer;}.trow.svelte-7gk24t td:where(.svelte-7gk24t) {padding:6px 8px;border-bottom:1px solid var(--border);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--text-muted);vertical-align:middle;}.trow.svelte-7gk24t:hover td:where(.svelte-7gk24t) {background:var(--bg-hover);}.trow.sel.svelte-7gk24t td:where(.svelte-7gk24t) {background:var(--library-wash);}.trow.sel.svelte-7gk24t td:where(.svelte-7gk24t):first-child {box-shadow:inset 2px 0 0 var(--library-green);}.row-focus.svelte-7gk24t {display:block;width:100%;text-align:left;padding:0;font:inherit;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}.row-focus.svelte-7gk24t .t:where(.svelte-7gk24t) {display:block;}.c-year.svelte-7gk24t, .c-added.svelte-7gk24t {font-variant-numeric:tabular-nums;}.c-citekey.svelte-7gk24t {font-family:var(--font-mono);font-size:calc(11.5px * var(--ui-scale, 1));}.c-pdf.svelte-7gk24t {text-align:center;}\n  /* a service's things, apart from the vault's: a band across the list with the way into the service's own app */.from-head.svelte-7gk24t {grid-column:1 / -1;display:flex;align-items:center;gap:8px;margin:14px 0 2px;padding:8px 10px;border-radius:var(--radius-sm);background:var(--bg-alt);border:1px solid var(--border);color:var(--text-muted);font-size:calc(12px * var(--ui-scale, 1));}.from-head.svelte-7gk24t:first-child {margin-top:0;}.from-head.svelte-7gk24t .fh:where(.svelte-7gk24t) {font-weight:600;letter-spacing:.02em;color:var(--heading);}.from-head.svelte-7gk24t .fc:where(.svelte-7gk24t) {color:var(--text-faint);font-variant-numeric:tabular-nums;}.home.svelte-7gk24t {display:inline-flex;align-items:center;gap:6px;}.from-home.svelte-7gk24t {margin-left:auto;display:inline-flex;align-items:center;gap:5px;}.row.svelte-7gk24t {display:grid;grid-template-columns:minmax(0, 1fr) auto;gap:4px 10px;width:100%;text-align:left;padding:11px 9px;border-radius:0;border-bottom:1px solid var(--border);}.row.svelte-7gk24t:hover {background:var(--bg-hover);}.row.sel.svelte-7gk24t {background:var(--library-wash);box-shadow:inset 2px 0 0 var(--library-green);}.card.svelte-7gk24t {display:flex;flex-direction:column;gap:4px;text-align:left;padding:4px;border-radius:var(--radius-sm);min-width:0;}\n  /* a library of thousands: items out of view are not laid out or painted (still in the page, for the marquee and keys) */.row.svelte-7gk24t {content-visibility:auto;contain-intrinsic-size:auto 52px;}\n  /* never a card: its height (a cover's 2:3 at the column's width, then two lines) is not one number, and WebKit kept\n     the guessed one for cards laid out again after the pane came back (titles drawn over the covers); covers already\n     load only near the view (LibraryCover) */.card.svelte-7gk24t:hover {background:var(--bg-hover);}.card.sel.svelte-7gk24t {background:var(--library-wash);box-shadow:inset 0 -3px 0 var(--library-green);}.card.svelte-7gk24t .t:where(.svelte-7gk24t) {font:500 calc(16px * var(--ui-scale, 1))/1.25 var(--library-serif);letter-spacing:-.02em;white-space:normal;display:-webkit-box;-webkit-line-clamp:2;line-clamp:2;-webkit-box-orient:vertical;}.card.svelte-7gk24t .m:where(.svelte-7gk24t) {font-size:.8em;}.t.svelte-7gk24t {grid-column:1;color:var(--library-ink);font-weight:550;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}.m.svelte-7gk24t {grid-column:1;color:var(--text-muted);font-size:.9em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}\n  /* how far along: a thin bar, the done part in the accent */.bar.svelte-7gk24t {display:block;height:3px;border-radius:2px;background:linear-gradient(to right, var(--library-green) calc(var(--p) * 100%), var(--border) 0);}.row.svelte-7gk24t .bar:where(.svelte-7gk24t) {grid-column:1 / -1;margin-top:3px;}.continue.svelte-7gk24t {flex:none;padding:0 var(--library-gutter) 12px;}.continue.svelte-7gk24t h2:where(.svelte-7gk24t) {margin:0 0 7px;font-size:calc(20px * var(--ui-scale, 1));}.strip.svelte-7gk24t {display:flex;gap:10px;overflow-x:auto;scrollbar-width:thin;padding:2px 2px 4px;}.go.svelte-7gk24t {flex:0 0 160px;max-width:73%;display:grid;grid-template-columns:34px minmax(0, 1fr);align-items:center;gap:9px;padding:6px 8px 6px 6px;border-radius:var(--radius-lg, 8px);background:var(--library-wash);text-align:left;}.go.svelte-7gk24t:hover {background:var(--bg-hover);}.reading.svelte-7gk24t {min-width:0;display:grid;gap:5px;}.go.svelte-7gk24t .t:where(.svelte-7gk24t) {font:500 calc(15px * var(--ui-scale, 1))/1.2 var(--library-serif);white-space:normal;display:-webkit-box;-webkit-line-clamp:2;line-clamp:2;-webkit-box-orient:vertical;}.go.svelte-7gk24t .tile {font-size:1em;}.flags.svelte-7gk24t {grid-column:2;grid-row:1 / span 2;display:flex;gap:4px;align-items:center;}.flag.svelte-7gk24t {font-size:calc(11px * var(--ui-scale, 1));padding:1px 6px;border-radius:999px;background:var(--bg-hover);color:var(--text-muted);}.flag.red.svelte-7gk24t {color:var(--red);background:color-mix(in srgb, var(--red) 14%, transparent);}.flag.green.svelte-7gk24t {color:var(--green);background:color-mix(in srgb, var(--green) 14%, transparent);}.empty-state.svelte-7gk24t {display:flex;flex-direction:column;align-items:flex-start;gap:10px;}.empty-state.svelte-7gk24t p:where(.svelte-7gk24t) {margin:0;}.empty-actions.svelte-7gk24t {display:flex;flex-wrap:wrap;gap:8px;}\n  /* a column; the linked mentions follow the item (at the bottom of a short card they stood apart, the column blank) */.detail.svelte-7gk24t {overflow:auto;min-width:0;padding:22px clamp(14px, 2.4%, 27px) 40px;border-left:1px solid var(--border);background:color-mix(in srgb, var(--library-wash) 26%, var(--bg));display:flex;flex-direction:column;container-type:inline-size;}.detail.svelte-7gk24t > * {flex-shrink:0;}.facts.svelte-7gk24t {display:grid;gap:14px;margin:8px 0 4px;}\n  /* the picture a fixed, modest width: the fields get the rest (beside a 42 % picture they broke letter by letter) */.facts.pic.svelte-7gk24t {grid-template-columns:120px minmax(0, 1fr);align-items:start;}.facts-pic.svelte-7gk24t .cover.big {width:120px;}.facts-pic.svelte-7gk24t .cover.big {max-height:240px;margin:0;}.facts.svelte-7gk24t dl:where(.svelte-7gk24t) {margin:0;}.narrow.svelte-7gk24t .facts.pic:where(.svelte-7gk24t) {grid-template-columns:96px minmax(0, 1fr);}\n  /* a narrow panel (the usual ~300 px column): the picture on its own line, the fields the panel's whole width —\n     beside it the values broke inside words */\n  @container (max-width: 460px) {.facts.pic.svelte-7gk24t {grid-template-columns:minmax(0, 1fr);}.facts-pic.svelte-7gk24t .cover.big {width:auto;max-width:140px;max-height:190px;}\n  }\n  /* the mentions follow the item, open (an item's panel is where they matter), never pinned under an empty column */.links-bar.svelte-7gk24t {margin:22px 0 0;padding-top:4px;display:flex;flex-direction:column;}.abstract.own.svelte-7gk24t {white-space:pre-line;}.more-notes.svelte-7gk24t {align-self:flex-start;margin-top:4px;}.kind.svelte-7gk24t {text-transform:uppercase;letter-spacing:.08em;font-size:calc(11px * var(--ui-scale, 1));font-weight:600;color:var(--library-green);}h2.svelte-7gk24t {margin:6px 0 8px;font:500 calc(26px * var(--ui-scale, 1))/1.13 var(--library-serif);letter-spacing:-.026em;color:var(--library-ink);overflow-wrap:anywhere;}.authors.svelte-7gk24t {margin:0;color:var(--text);}.venue.svelte-7gk24t {margin:2px 0 0;color:var(--text-muted);font-style:italic;}dl.svelte-7gk24t {display:grid;grid-template-columns:max-content minmax(0, 1fr);gap:3px 12px;font-size:.9em;margin:10px 0;}dt.svelte-7gk24t {color:var(--text-faint);}dd.svelte-7gk24t {margin:0;overflow-wrap:anywhere;}.actions.svelte-7gk24t {display:flex;flex-wrap:wrap;gap:6px;margin:14px 0 8px;}.choice.svelte-7gk24t {display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:4px 0 10px;}.choice.svelte-7gk24t span:where(.svelte-7gk24t) {color:var(--text-faint);font-size:.85em;margin-right:2px;}.links.svelte-7gk24t {display:flex;flex-wrap:wrap;gap:14px;margin:6px 0;}.links.svelte-7gk24t a:where(.svelte-7gk24t) {display:inline-flex;gap:5px;align-items:center;color:var(--link, var(--library-green));text-decoration:none;font-size:.92em;}.links.svelte-7gk24t a:where(.svelte-7gk24t):hover {text-decoration:underline;}.tags.svelte-7gk24t {display:flex;flex-wrap:wrap;gap:6px;margin:8px 0;}.tag.svelte-7gk24t {font-size:calc(11.5px * var(--ui-scale, 1));padding:2px 9px;border-radius:999px;border:1px solid var(--border);color:var(--text-muted);}.tag.svelte-7gk24t:hover {color:var(--text);border-color:var(--library-green);}h3.svelte-7gk24t {margin:18px 0 6px;font-size:calc(11px * var(--ui-scale, 1));text-transform:uppercase;letter-spacing:.07em;color:var(--text-muted);}.abstract.svelte-7gk24t {margin:0;line-height:1.6;color:var(--text);}.pad.svelte-7gk24t {padding:12px 16px;}\n  /* the covers are a grid: the \"nothing here\" line spans all its columns (on a phone it sat in one, a word a line) */.list.svelte-7gk24t .none:where(.svelte-7gk24t) {grid-column:1 / -1;} /* only the list's: the detail's empty column must stay in its own column */\n\n  /* narrow: one column; groups as a row of chips; the card as a sheet over the list */.narrow.svelte-7gk24t header:where(.svelte-7gk24t) {padding:14px var(--library-gutter) 10px;gap:9px;}.narrow.svelte-7gk24t h1:where(.svelte-7gk24t) {font-size:calc(30px * var(--ui-scale, 1));}.narrow.svelte-7gk24t .view-controls:where(.svelte-7gk24t) {justify-content:flex-start;}.narrow.svelte-7gk24t .search:where(.svelte-7gk24t) input:where(.svelte-7gk24t) {font-size:max(16px, calc(13px * var(--ui-scale, 1)));}.narrow.svelte-7gk24t .types:where(.svelte-7gk24t) {padding:0 var(--library-gutter) 8px;flex-wrap:nowrap;overflow-x:auto;}.narrow.svelte-7gk24t .body:where(.svelte-7gk24t), .narrow.svelte-7gk24t .body.bare:where(.svelte-7gk24t) {display:flex;flex-direction:column;}.narrow.svelte-7gk24t .side:where(.svelte-7gk24t) {flex:none;flex-direction:row;align-items:center;gap:6px;overflow-x:auto;overflow-y:hidden;border-right:0;border-bottom:1px solid var(--border);padding:6px 12px;}.narrow.svelte-7gk24t .side:where(.svelte-7gk24t) h4:where(.svelte-7gk24t), .narrow.svelte-7gk24t .side:where(.svelte-7gk24t) .h4:where(.svelte-7gk24t) {margin:0 2px 0 6px;flex:none;}.narrow.svelte-7gk24t .side:where(.svelte-7gk24t) .item:where(.svelte-7gk24t) {width:auto;flex:none;max-width:70vw;padding:5px 10px;border-radius:999px;border:1px solid var(--border);}.narrow.svelte-7gk24t .side:where(.svelte-7gk24t) .item.on:where(.svelte-7gk24t) {box-shadow:none;border-color:var(--library-green);}.narrow.svelte-7gk24t .list:where(.svelte-7gk24t) {flex:1;border-right:0;}.narrow.svelte-7gk24t .zot-table:where(.svelte-7gk24t) {min-width:640px;}.narrow.svelte-7gk24t .list.covers:where(.svelte-7gk24t) {grid-template-columns:repeat(auto-fill, minmax(104px, 1fr));gap:12px 10px;padding:10px 12px;}.scrim.svelte-7gk24t {position:absolute;inset:0;z-index:6;background:var(--scrim);border:0;padding:0;cursor:default;}.narrow.svelte-7gk24t .detail:where(.svelte-7gk24t) {position:absolute;left:0;right:0;bottom:0;z-index:7;max-height:80%;padding:18px 16px calc(24px + env(safe-area-inset-bottom, 0px));background:var(--bg-elev);border-top:1px solid var(--border-strong);border-radius:14px 14px 0 0;box-shadow:var(--shadow-pop);}.narrow.svelte-7gk24t .detail:where(.svelte-7gk24t) .cover.big {max-height:180px;}\n  /* stays at the sheet's top right while its card scrolls */.close.svelte-7gk24t {position:sticky;top:0;align-self:flex-end;z-index:1;margin:-8px -6px 0 8px;width:36px;height:36px;display:grid;place-items:center;border-radius:50%;background:var(--bg-hover);}"
};
function ss(e, t) {
	Ge(t, !0), ai(e, os);
	let n = (e, t = d) => {
		var n = Ba();
		let r;
		var i = R(n), a = (e) => {
			Pa(e, {
				get name() {
					return t().icon;
				},
				size: 14
			});
		};
		X(i, (e) => {
			t().icon && e(a);
		});
		var o = B(i);
		O(n), V(() => {
			r = Q(n, 1, "btn svelte-7gk24t", null, r, {
				primary: t().primary,
				danger: t().danger
			}), n.disabled = t().disabled, $(n, "title", t().title), Y(o, ` ${t().label ?? ""}`);
		}), K("click", n, () => void ke(t())), J(e, n);
	}, r = (e, t = d, n = d, r) => {
		let i = /* @__PURE__ */ ht(() => m(r?.(), !1));
		var a = Ua(), o = R(a), s = R(o);
		Pa(s, {
			name: "more",
			size: 15
		});
		var c = B(s), l = (e) => {
			var n = Va(), r = z(n, !0);
			V(() => Y(r, t())), J(e, n);
		};
		X(c, (e) => {
			W(i) && e(l);
		}), O(o);
		var u = B(o, 2);
		Z(u, 21, n, (e) => e.label, (e, t) => {
			var n = Ha();
			let r;
			var i = R(n), a = (e) => {
				Pa(e, {
					get name() {
						return W(t).icon;
					},
					size: 14
				});
			};
			X(i, (e) => {
				W(t).icon && e(a);
			});
			var o = z(B(i), !0);
			O(n), V(() => {
				r = Q(n, 1, "btn svelte-7gk24t", null, r, { danger: W(t).danger }), n.disabled = W(t).disabled, $(n, "title", W(t).title), Y(o, W(t).label);
			}), K("click", n, (e) => {
				let n = e.currentTarget.closest("details");
				n && (n.open = !1, n.querySelector("summary")?.focus()), ke(W(t));
			}), J(e, n);
		}), O(u), O(a), V(() => {
			$(o, "aria-label", t()), $(o, "title", t()), $(u, "aria-label", t());
		}), K("focusout", a, (e) => {
			e.currentTarget.contains(e.relatedTarget) || (e.currentTarget.open = !1);
		}), J(e, a);
	}, i = /* @__PURE__ */ N(() => t.source), a = (e, n, r = "info", i) => t.kandinsky.toast(e, n, r, { timeout: i }), o = (e) => t.kandinsky.richTitle(e), s = /* @__PURE__ */ F(L(G(() => na.get(t.source.id) ?? []))), c = /* @__PURE__ */ F(""), l = /* @__PURE__ */ F(L(G(() => ra.get(t.source.id)?.q ?? ""))), u = G(() => ra.get(t.source.id)), f = /* @__PURE__ */ F(L(u?.scope ?? { kind: "all" })), p = /* @__PURE__ */ F(L(u?.tab ?? null)), g = /* @__PURE__ */ F(L(!!u?.tagsOpen)), _ = /* @__PURE__ */ F(L(G(() => ra.get(t.source.id)?.selId ?? null))), v = /* @__PURE__ */ F(L(G(() => ra.get(t.source.id)?.sortId ?? t.source.sorts[0]?.id ?? ""))), y = /* @__PURE__ */ F(L(G(() => ra.get(t.source.id)?.sortDesc ?? null))), b = /* @__PURE__ */ F(""), x = /* @__PURE__ */ F(L(G(() => ra.get(t.source.id)?.layout ?? t.source.layouts[0]))), ee = /* @__PURE__ */ F(L(G(() => W(i).initialTools ?? []))), te = /* @__PURE__ */ N(() => W(ee).filter((e) => e.more)), S, ne = [
		{
			id: "title",
			label: "Title"
		},
		{
			id: "subtitle",
			label: "Subtitle"
		},
		{
			id: "year",
			label: "Year"
		},
		{
			id: "type",
			label: "Type"
		},
		{
			id: "added",
			label: "Added"
		}
	], re = /* @__PURE__ */ N(() => W(i).tableColumns?.length ? W(i).tableColumns : ne);
	function ie(e, t) {
		let n = e, r = n.columns, i = t.key ?? t.id;
		switch (i) {
			case "title": return n.title;
			case "creators":
			case "author": return r?.creators ?? n.sub ?? "";
			case "subtitle": return r?.subtitle ?? n.sub ?? "";
			case "year": return r?.year ?? "";
			case "venue": return r?.venue ?? "";
			case "publisher": return r?.publisher ?? "";
			case "citekey": return r?.citekey ?? n.id;
			case "kind":
			case "type": return r?.kind ?? r?.type ?? "";
			case "added": return r?.added ?? "";
			default: {
				let e = r?.[i];
				return typeof e == "string" ? e : "";
			}
		}
	}
	function ae(e) {
		return e.columns?.hasPdf === void 0 ? !e.flags?.some((e) => e.label === "no PDF") && !!e.flags?.some((e) => e.label === "PDF") : e.columns.hasPdf;
	}
	async function oe() {
		try {
			let e = new Map(W(s).map((e) => [e.id, e])), n = await t.source.load();
			I(s, (t.source.from ? n : n.filter((e) => !e.from)).map((t) => {
				let n = e.get(t.id);
				return n && JSON.stringify(n) === JSON.stringify(t) ? n : t;
			}), !0), na.set(t.source.id, W(s)), I(c, "");
		} catch (e) {
			I(c, Qi(e), !0);
		}
	}
	let se = /* @__PURE__ */ N(() => ca(W(s), (e) => e.groups, t.source.groupOrder)), ce = /* @__PURE__ */ N(() => W(se).some(([e]) => e.includes(aa))), le = /* @__PURE__ */ F(L([])), ue = /* @__PURE__ */ F(L([])), de = /* @__PURE__ */ N(() => new Set([...W(le), ...W(se).map(([e]) => e.split(aa)[0])].filter((e) => !W(ue).includes(e)))), fe = /* @__PURE__ */ N(() => W(ce) ? sa(W(se), W(de)) : []);
	function pe(e) {
		W(de).has(e) ? (I(le, W(le).filter((t) => t !== e), !0), I(ue, [...W(ue), e], !0)) : (I(ue, W(ue).filter((t) => t !== e), !0), I(le, [...W(le), e], !0));
	}
	let me = /* @__PURE__ */ N(() => ca(W(s), (e) => e.tags)), he = /* @__PURE__ */ N(() => {
		let e = W(s);
		return (typeof t.source.tabs == "function" ? t.source.tabs() : t.source.tabs ?? []).map((t) => ({
			...t,
			n: e.filter((e) => e.tab === t.id).length
		})).filter((e) => e.n || e.always);
	}), ge = (e, t) => W(f).kind === e && (e === "all" || W(f).name === t), _e = (e) => (!W(p) || e.tab === W(p)) && (W(f).kind === "all" || (W(f).kind === "group" ? oa(e.groups, W(f).name) : (e.tags ?? []).includes(W(f).name))), ve = /* @__PURE__ */ N(() => W(s).filter((e) => _e(e) && ia(e, W(l)))), ye = /* @__PURE__ */ N(() => t.source.sorts.find((e) => e.id === W(v))), C = /* @__PURE__ */ N(() => W(y) ?? !!W(ye)?.desc), be = (e) => e ? e.from ?? t.source.from ?? "" : "", xe = /* @__PURE__ */ N(() => {
		let e = ea(W(ve), {
			id: W(v),
			desc: W(C)
		}), t = [...new Set(e.map(be).filter(Boolean))];
		return [...e.filter((e) => !be(e)), ...t.flatMap((t) => e.filter((e) => be(e) === t))];
	}), Se = /* @__PURE__ */ N(() => W(s).filter((e) => !be(e)).length), Ce = (e) => t.source.homes?.find((t) => t.from === e), w = /* @__PURE__ */ N(() => W(xe).find((e) => e.id === W(_)) ?? W(xe)[0] ?? null);
	function we(e) {
		let n;
		W(v) === e ? n = !W(C) : (I(v, e, !0), n = t.source.sorts.find((t) => t.id === e)?.desc ?? (e === "year" || e === "added" || e === "pdf")), I(y, n, !0);
		let r = W(re).find((t) => t.id === e)?.label ?? e;
		I(b, `Sorted by ${r}, ${n ? "descending" : "ascending"}`);
	}
	let Te = /* @__PURE__ */ N(() => W(l) || W(f).kind !== "all" ? [] : ta(W(s).filter((e) => (!W(p) || e.tab === W(p)) && (!W(Se) || !be(e))), 8));
	function T(e) {
		t.source.open ? t.source.open(e) : (I(_, e.id, !0), I(A, [e.id], !0));
	}
	let Ee = /* @__PURE__ */ F(1e3), E = /* @__PURE__ */ N(() => W(Ee) < 700), De = /* @__PURE__ */ N(() => W(E) ? W(_) !== null && W(w)?.id === W(_) ? W(w) : null : W(w)), D = /* @__PURE__ */ F(null);
	yn(() => {
		let e = W(w);
		if (!e) {
			I(D, null);
			return;
		}
		let n = G(() => t.source.detail(e));
		if (!(n instanceof Promise)) {
			I(D, n, !0);
			return;
		}
		let r = !0;
		return n.then((e) => {
			r && I(D, e, !0);
		}, (e) => {
			r && I(c, Qi(e), !0);
		}), () => {
			r = !1;
		};
	});
	let k = /* @__PURE__ */ F(null);
	async function ke(e) {
		if ("edit" in e) {
			I(k, {
				def: e.edit,
				values: Object.fromEntries(e.edit.fields.map((e) => [e.key, e.value]))
			}, !0);
			return;
		}
		"confirm" in e && !await t.kandinsky.confirm(e.confirm.title, {
			hint: e.confirm.hint,
			ok: e.confirm.button,
			danger: !0
		}) || await Ae(e.run);
	}
	async function Ae(e) {
		let t;
		try {
			t = await e();
		} catch (e) {
			a("It did not work", Qi(e), "error");
		}
		await oe(), typeof t == "string" && t && (I(_, t, !0), I(A, [t], !0));
	}
	async function je() {
		if (W(k)) try {
			await W(k).def.save(W(k).values), I(k, null), await oe();
		} catch (e) {
			a("Could not save", Qi(e), "error");
		}
	}
	let Me = /* @__PURE__ */ N(() => W(w)?.id);
	yn(() => {
		W(Me), I(k, null);
	});
	let Ne = /* @__PURE__ */ F(!1), Pe = /* @__PURE__ */ F("");
	async function Fe() {
		if (t.source.add && W(Pe).trim() && !W(Ne)) {
			I(Ne, !0);
			try {
				let e = await t.source.add.run(W(Pe).trim());
				await oe(), e && I(_, e, !0), I(Pe, "");
			} catch (e) {
				a("Could not add it", Qi(e), "error", 9e3);
			} finally {
				I(Ne, !1);
			}
		}
	}
	let Ie = /* @__PURE__ */ F(!1);
	async function Le(e) {
		if (e.preventDefault(), I(Ie, !1), !t.source.drop) return;
		let n = [...e.dataTransfer?.files ?? []].filter((e) => t.source.drop.accept.test(e.name));
		if (!n.length) {
			a("Nothing here can take these files");
			return;
		}
		let r = await t.source.drop.run(n, W(f).kind === "group" ? W(f).name : void 0);
		await oe(), r && (I(_, r, !0), I(A, [r], !0));
	}
	let Re = "text/x-kandinsky-library", ze = /* @__PURE__ */ F(null);
	function Be(e, t) {
		let n = W(A).length > 1 && W(Ue).has(t.id) ? W(A) : [t.id];
		e.dataTransfer?.setData(Re, JSON.stringify(n)), e.dataTransfer && (e.dataTransfer.effectAllowed = "move");
	}
	let Ve = (e) => ({
		ondragover: (n) => {
			t.source.regroup && n.dataTransfer?.types.includes(Re) && (n.preventDefault(), I(ze, e, !0));
		},
		ondragleave: () => {
			W(ze) === e && I(ze, null);
		},
		ondrop: async (n) => {
			let r = JSON.parse(n.dataTransfer?.getData(Re) || "[]");
			if (t.source.regroup && r.length) {
				n.preventDefault(), n.stopPropagation(), I(ze, null);
				try {
					await t.source.regroup(W(s).filter((e) => r.includes(e.id)), e);
				} catch (e) {
					a("Not moved", Qi(e), "error");
				}
				await oe();
			}
		}
	}), A = /* @__PURE__ */ F(L([])), He = null, Ue = /* @__PURE__ */ N(() => new Set(W(A))), j = /* @__PURE__ */ N(() => W(xe).filter((e) => W(Ue).has(e.id))), We = (e) => W(A).length > 1 ? W(Ue).has(e.id) : W(De)?.id === e.id;
	function qe(e, n) {
		if (W(E) && t.source.open && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.target.closest(".wrap")) {
			t.source.open(n);
			return;
		}
		if (e.ctrlKey || e.metaKey) {
			let e = W(A).length ? W(A) : W(w) ? [W(w).id] : [];
			I(A, e.includes(n.id) ? e.filter((e) => e !== n.id) : [...e, n.id], !0);
		} else if (e.shiftKey && He) {
			let e = W(xe).findIndex((e) => e.id === He), t = W(xe).indexOf(n);
			I(A, e < 0 ? [n.id] : W(xe).slice(Math.min(e, t), Math.max(e, t) + 1).map((e) => e.id), !0);
		} else I(A, [n.id], !0);
		e.shiftKey || (He = n.id), I(_, n.id, !0);
	}
	async function Je(e, n) {
		if (typeof t.kandinsky.shell.popMenu != "function") return;
		if (W(A).length > 1 && W(Ue).has(n.id)) {
			t.kandinsky.shell.popMenu(e, W(Ze).map((e) => ({
				label: e.label,
				icon: e.icon,
				danger: e.danger,
				disabled: e.disabled,
				run: () => ke(e)
			})));
			return;
		}
		I(A, [n.id], !0), He = n.id, I(_, n.id, !0);
		let r = t.source.detail(n), i = r instanceof Promise ? null : r, a = [];
		if (t.source.open && !i?.actions.some((e) => e.primary) && a.push({
			label: "Open",
			icon: "book-open",
			run: () => t.source.open(n)
		}), i) {
			let e = (e) => ({
				label: "confirm" in e ? `${e.label.replace(/…$/, "")}…` : e.label,
				icon: e.icon,
				danger: e.danger,
				disabled: e.disabled,
				run: () => ke(e)
			});
			if (a.push(...i.actions.filter((e) => !e.more && !e.danger).map(e)), i.choice) {
				a.push(null);
				for (let e of i.choice.options) a.push({
					label: `${e.on ? "✓ " : ""}${e.label}`,
					detail: i.choice.label,
					disabled: e.on,
					run: () => Ae(e.run)
				});
			}
			a.push(null, ...i.actions.filter((e) => e.more && !e.danger).map(e)), a.push(null, ...i.actions.filter((e) => e.danger).map(e));
		}
		t.kandinsky.shell.popMenu(e, a.map((e) => e && {
			...e,
			run: async () => {
				await e.run();
			}
		}), {
			path: n.note,
			openLabel: t.source.open ? "Open its note" : "Open"
		});
	}
	let Ye = [];
	function Xe(e, t) {
		t ? Ye.length || (Ye = W(A)) : Ye = [], I(A, [.../* @__PURE__ */ new Set([...Ye, ...e])], !0), e.length && I(_, e.at(-1), !0);
	}
	let Ze = /* @__PURE__ */ N(() => {
		let e = W(j);
		if (e.length < 2) return [];
		let n = t.source.open;
		return [...n ? [{
			label: `Open ${e.length}`,
			icon: "folder-open",
			primary: !0,
			run: () => {
				for (let t of e.slice(0, 20)) n(t);
			}
		}] : [], ...t.source.many?.(e) ?? []];
	});
	function Qe(e) {
		if (!W(xe).length) return;
		let t = Math.max(0, Math.min(W(xe).length - 1, (W(w) ? W(xe).indexOf(W(w)) : -1) + e));
		I(_, W(xe)[t].id, !0), I(A, [W(_)], !0), He = W(_);
		let n = !!S?.contains(document.activeElement);
		requestAnimationFrame(() => {
			let e = S?.querySelector(".row.sel, .card.sel, .trow.sel");
			e?.scrollIntoView({ block: "nearest" }), n && (e?.querySelector(".row-focus") ?? e)?.focus();
		});
	}
	function $e(e) {
		let n = e.target;
		if (e.defaultPrevented || n.closest("input, select, textarea")) return;
		let r = n.closest(".disclosure[open]");
		if (r) {
			e.key === "Escape" && (e.preventDefault(), e.stopPropagation(), r.open = !1, r.querySelector("summary")?.focus());
			return;
		}
		if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
			e.preventDefault(), I(A, W(xe).map((e) => e.id), !0);
			return;
		}
		if (e.key === "Escape" && W(A).length > 1) {
			e.preventDefault(), I(A, W(w) ? [W(w).id] : [], !0);
			return;
		}
		if (e.key === "Escape" && W(E) && W(_)) {
			e.preventDefault(), I(_, null);
			return;
		}
		if (e.ctrlKey || ga(e) || e.altKey) return;
		let i = e.key;
		if (i === "ArrowDown" || i === "j" || W(x) === "covers" && i === "ArrowRight") Qe(1);
		else if (i === "ArrowUp" || i === "k" || W(x) === "covers" && i === "ArrowLeft") Qe(-1);
		else if (i === "Enter" && W(w) && t.source.open && !n.closest("button:not(.row, .card, .row-focus), a, summary")) t.source.open(W(w));
		else if (W(w) && t.source.keys?.[i]) t.source.keys[i](W(w));
		else return;
		e.preventDefault();
	}
	function M(e, n) {
		return { destroy: t.kandinsky.mountBlock(e, {
			type: "backlinks",
			path: n,
			open: !0
		}) };
	}
	yn(() => {
		ra.set(t.source.id, {
			scope: W(f),
			tab: W(p),
			q: W(l),
			selId: W(_),
			sortId: W(v),
			sortDesc: W(y),
			tagsOpen: W(g),
			layout: W(x),
			scroll: G(() => ra.get(t.source.id)?.scroll ?? 0)
		});
	});
	let et = () => {
		let e = ra.get(t.source.id);
		e && S && (e.scroll = S.scrollTop);
	};
	Yi(() => {
		let e = ra.get(t.source.id)?.scroll ?? 0;
		e && S && requestAnimationFrame(() => {
			S.scrollTop = e;
		}), S?.addEventListener("scroll", et, { passive: !0 }), oe(), t.source.tools?.().then((e) => I(ee, e, !0), () => {});
		let n, r = t.source.watch?.(() => {
			clearTimeout(n), n = setTimeout(oe, 1200);
		});
		return () => {
			r?.(), clearTimeout(n), S?.removeEventListener("scroll", et);
		};
	});
	var tt = as();
	let nt;
	var it = R(tt), at = (e) => {
		var n = Wa(), r = z(n, !0);
		V(() => Y(r, t.source.drop.hint)), J(e, n);
	};
	X(it, (e) => {
		W(Ie) && t.source.drop && e(at);
	});
	var ot = B(it, 2), st = R(ot), ct = R(st), lt = R(ct), ut = z(lt, !0), dt = z(B(lt, 2));
	O(ct);
	var ft = B(ct, 2), pt = R(ft);
	Z(pt, 17, () => t.source.homes ?? [], (e) => e.from, (e, t) => {
		var n = Ga(), r = R(n);
		Pa(B(r), {
			name: "external-link",
			size: 12
		}), O(n), V(() => {
			$(n, "title", `Open ${W(t).from ?? ""} in its own tab`), Y(r, `${W(t).label ?? ""} `);
		}), K("click", n, () => void Ae(W(t).run)), J(e, n);
	});
	var mt = B(pt, 2);
	Z(mt, 17, () => W(ee).filter((e) => !e.more), (e) => e.label, (e, t) => {
		n(e, () => W(t));
	});
	var gt = B(mt, 2), _t = (e) => {
		r(e, () => "Library actions", () => W(te), () => !0);
	};
	X(gt, (e) => {
		W(te).length && e(_t);
	}), O(ft), O(st);
	var vt = B(st, 2), yt = R(vt), bt = R(yt);
	Pa(bt, {
		name: "search",
		size: 15
	});
	var xt = B(bt, 2);
	Ni(xt), O(yt);
	var P = B(yt, 2), St = (e) => {
		var n = Ja(), r = R(n), i = (e) => {
			{
				let n = /* @__PURE__ */ N(() => t.source.sorts.map((e) => ({
					value: e.id,
					label: `Sort: ${e.label}`
				})));
				Da(e, {
					get value() {
						return W(v);
					},
					label: "Sort by",
					onchange: (e) => {
						I(v, e, !0), I(y, null);
					},
					get options() {
						return W(n);
					}
				});
			}
		};
		X(r, (e) => {
			t.source.sorts.length > 1 && e(i);
		});
		var a = B(r, 2), o = (e) => {
			var n = qa();
			Z(n, 20, () => t.source.layouts, (e) => e, (e, t) => {
				var n = Ka();
				let r;
				var i = z(n, !0);
				V(() => {
					$(n, "aria-checked", W(x) === t), r = Q(n, 1, "svelte-7gk24t", null, r, { on: W(x) === t }), Y(i, t === "covers" ? "Covers" : t === "table" ? "Table" : "List");
				}), K("click", n, () => I(x, t, !0)), J(e, n);
			}), O(n), J(e, n);
		};
		X(a, (e) => {
			t.source.layouts.length > 1 && e(o);
		}), O(n), J(e, n);
	};
	X(P, (e) => {
		(t.source.sorts.length > 1 || t.source.layouts.length > 1) && e(St);
	}), O(vt);
	var Ct = B(vt, 2), wt = (e) => {
		var n = Ya(), r = R(n);
		Ni(r);
		var i = B(r, 2), a = z(i, !0);
		O(n), V((e) => {
			$(r, "aria-label", t.source.add.placeholder), $(r, "placeholder", t.source.add.placeholder), r.disabled = W(Ne), i.disabled = e, Y(a, W(Ne) ? t.source.add.busy : "Add");
		}, [() => !W(Pe).trim() || W(Ne)]), Dr("submit", n, (e) => {
			e.preventDefault(), Fe();
		}), zi(r, () => W(Pe), (e) => I(Pe, e)), J(e, n);
	};
	X(Ct, (e) => {
		t.source.add && e(wt);
	}), O(ot);
	var Tt = B(ot, 2), Et = (e) => {
		var t = Za(), n = R(t);
		let r;
		var i = z(B(R(n)), !0);
		O(n), Z(B(n, 2), 17, () => W(he), (e) => e.id, (e, t) => {
			var n = Xa();
			let r;
			var i = R(n), a = z(B(i), !0);
			O(n), V(() => {
				r = Q(n, 1, "chip svelte-7gk24t", null, r, { on: W(p) === W(t).id }), $(n, "aria-pressed", W(p) === W(t).id), Y(i, `${W(t).title ?? ""} `), Y(a, W(t).n);
			}), K("click", n, () => I(p, W(p) === W(t).id ? null : W(t).id, !0)), J(e, n);
		}), O(t), V(() => {
			r = Q(n, 1, "chip svelte-7gk24t", null, r, { on: !W(p) }), $(n, "aria-pressed", !W(p)), Y(i, W(s).length);
		}), K("click", n, () => I(p, null)), J(e, t);
	};
	X(Tt, (e) => {
		W(he).length > 1 && e(Et);
	});
	var Dt = B(Tt, 2), Ot = (e) => {
		var n = $a(), r = R(n, !0), i = B(r), a = (e) => {
			var n = Qa(), r = z(n, !0);
			V(() => Y(r, t.source.setup.label)), K("click", n, () => void Ae(async () => {
				await t.source.setup?.run(), await oe();
			})), J(e, n);
		};
		X(i, (e) => {
			t.source.setup && e(a);
		}), O(n), V(() => Y(r, t.source.setup ? t.source.empty : W(c))), J(e, n);
	};
	X(Dt, (e) => {
		W(c) && e(Ot);
	});
	var kt = B(Dt, 2), At = (e) => {
		var n = no(), r = B(R(n), 2);
		Z(r, 21, () => W(Te), (e) => e.id, (e, n) => {
			var r = to(), i = R(r);
			za(i, {
				get kandinsky() {
					return t.kandinsky;
				},
				get cover() {
					return W(n).cover;
				},
				get title() {
					return W(n).title;
				}
			});
			var a = B(i, 2), s = R(a);
			ii(s, () => o(W(n).title), !0), O(s);
			var c = B(s, 2), l = (e) => {
				var t = eo();
				let r;
				V((e) => {
					$(t, "aria-label", `${e ?? ""} %`), r = _i(t, "", r, { "--p": W(n).progress });
				}, [() => Math.round(W(n).progress * 100)]), J(e, t);
			};
			X(c, (e) => {
				W(n).progress && e(l);
			}), O(a), O(r), V(() => $(r, "title", t.source.open ? `Open ${W(n).title}` : W(n).title)), K("click", r, () => T(W(n))), J(e, r);
		}), O(r), O(n), J(e, n);
	};
	X(kt, (e) => {
		W(Te).length && e(At);
	});
	var jt = B(kt, 2);
	let Mt;
	var Nt = R(jt), Pt = (e) => {
		var n = uo(), r = R(n);
		let i;
		var a = R(r);
		Pa(a, {
			get name() {
				return t.source.icon;
			},
			size: 14
		});
		var o = B(a), c = z(o), l = z(B(o), !0);
		O(r);
		var u = B(r, 2), d = (e) => {
			var n = so(), r = sn(n), i = z(r, !0), a = B(r, 2), o = (e) => {
				var t = Ir();
				Z(sn(t), 17, () => W(fe), (e) => e.path, (e, t) => {
					var n = ao();
					let r;
					var i = R(n), a = (e) => {
						var n = ro(), r = R(n);
						{
							let e = /* @__PURE__ */ N(() => W(de).has(W(t).path) ? "chevron-down" : "chevron");
							Pa(r, {
								get name() {
									return W(e);
								},
								size: 12
							});
						}
						O(n), V((e, t) => {
							$(n, "aria-label", e), $(n, "aria-expanded", t);
						}, [() => W(de).has(W(t).path) ? `Close ${W(t).name}` : `Open ${W(t).name}`, () => W(de).has(W(t).path)]), K("click", n, () => pe(W(t).path)), J(e, n);
					}, o = (e) => {
						J(e, io());
					};
					X(i, (e) => {
						W(t).kids ? e(a) : e(o, -1);
					});
					var s = B(i, 2), c = () => I(f, {
						kind: "group",
						name: W(t).path
					}, !0), l = () => W(t).kids && pe(W(t).path);
					Fi(s, (e, n) => ({
						class: "item",
						onclick: c,
						ondblclick: l,
						title: W(t).path,
						...e,
						[Ti]: {
							on: n,
							drop: W(ze) === W(t).path
						}
					}), [() => Ve(W(t).path), () => ge("group", W(t).path)], void 0, void 0, "svelte-7gk24t");
					var u = R(s);
					{
						let e = /* @__PURE__ */ N(() => W(de).has(W(t).path) && W(t).kids ? "folder-open" : "folder");
						Pa(u, {
							get name() {
								return W(e);
							},
							size: 14
						});
					}
					var d = B(u), p = z(d, !0), m = z(B(d), !0);
					O(s), O(n), V(() => {
						r = _i(n, "", r, { "padding-left": `${W(t).depth * 12}px` }), Y(p, W(t).name), Y(m, W(t).count);
					}), J(e, n);
				}), J(e, t);
			}, s = (e) => {
				var t = Ir();
				Z(sn(t), 17, () => W(se), ([e, t]) => e, (e, t) => {
					var n = /* @__PURE__ */ N(() => h(W(t), 2));
					let r = () => W(n)[0], i = () => W(n)[1];
					var a = oo(), o = () => I(f, {
						kind: "group",
						name: r()
					}, !0);
					Fi(a, (e, t) => ({
						class: "item",
						onclick: o,
						title: r(),
						...e,
						[Ti]: {
							on: t,
							drop: W(ze) === r()
						}
					}), [() => Ve(r()), () => ge("group", r())], void 0, void 0, "svelte-7gk24t");
					var s = R(a);
					Pa(s, {
						name: "folder",
						size: 14
					});
					var c = B(s), l = z(c, !0), u = z(B(c), !0);
					O(a), V(() => {
						Y(l, r()), Y(u, i());
					}), J(e, a);
				}), J(e, t);
			};
			X(a, (e) => {
				W(ce) ? e(o) : e(s, -1);
			}), V(() => Y(i, t.source.groupsTitle ?? "Groups")), J(e, n);
		};
		X(u, (e) => {
			W(se).length && e(d);
		});
		var p = B(u, 2), m = (e) => {
			var t = lo(), n = sn(t), r = R(n);
			{
				let e = /* @__PURE__ */ N(() => W(g) ? "chevron-down" : "chevron");
				Pa(r, {
					get name() {
						return W(e);
					},
					size: 12
				});
			}
			var i = z(B(r, 2), !0);
			O(n);
			var a = B(n, 2), o = (e) => {
				var t = Ir();
				Z(sn(t), 17, () => W(me), ([e, t]) => e, (e, t) => {
					var n = /* @__PURE__ */ N(() => h(W(t), 2));
					let r = () => W(n)[0], i = () => W(n)[1];
					var a = Ir(), o = sn(a), s = (e) => {
						var t = co();
						let n;
						var a = B(R(t)), o = z(a, !0), s = z(B(a), !0);
						O(t), V((e) => {
							n = Q(t, 1, "item tagitem svelte-7gk24t", null, n, { on: e }), $(t, "title", r()), Y(o, r()), Y(s, i());
						}, [() => ge("tag", r())]), K("click", t, () => I(f, {
							kind: "tag",
							name: r()
						}, !0)), J(e, t);
					}, c = /* @__PURE__ */ N(() => W(g) || ge("tag", r()));
					X(o, (e) => {
						W(c) && e(s);
					}), J(e, a);
				}), J(e, t);
			};
			X(a, (e) => {
				(W(g) || W(f).kind === "tag") && e(o);
			}), V(() => {
				$(n, "aria-expanded", W(g)), Y(i, W(me).length);
			}), K("click", n, () => I(g, !W(g))), J(e, t);
		};
		X(p, (e) => {
			W(me).length && e(m);
		}), O(n), V((e) => {
			$(n, "aria-label", t.source.groupsTitle ?? "Groups"), i = Q(r, 1, "item svelte-7gk24t", null, i, { on: e }), Y(c, `All ${t.source.noun ?? ""}`), Y(l, W(s).length);
		}, [() => ge("all")]), K("click", r, () => I(f, { kind: "all" }, !0)), J(e, n);
	};
	X(Nt, (e) => {
		(W(se).length || W(me).length) && e(Pt);
	});
	var Ft = B(Nt, 2);
	let It;
	var Lt = R(Ft), Rt = (e) => {
		var n = bo(), r = sn(n), i = z(r, !0), a = B(r, 2), s = R(a), c = z(s, !0), l = B(s), u = R(l);
		Z(u, 21, () => W(re), (e) => e.id, (e, t) => {
			var n = fo(), r = R(n), i = R(r), a = z(i, !0), o = z(B(i), !0);
			O(r), O(n), V(() => {
				Q(n, 1, `col-${W(t).id ?? ""}`, "svelte-7gk24t"), $(n, "aria-sort", W(v) === W(t).id ? W(C) ? "descending" : "ascending" : void 0), Y(a, W(t).label), Y(o, W(v) === W(t).id ? W(C) ? " ↓" : " ↑" : "");
			}), K("click", r, () => we(W(t).id)), J(e, n);
		}), O(u), O(l);
		var d = B(l);
		Z(d, 21, () => W(xe), (e) => e.id, (e, n) => {
			var r = yo();
			let i;
			Z(r, 21, () => W(re), (e) => e.id, (e, r) => {
				var i = Ir(), a = sn(i), s = (e) => {
					var r = po(), i = R(r), a = R(i);
					ii(a, () => o(W(n).title), !0), O(a), O(i), O(r), V(() => $(r, "title", W(n).title)), K("click", i, (e) => {
						e.stopPropagation(), qe(e, W(n));
					}), K("dblclick", i, (e) => {
						e.stopPropagation(), t.source.open?.(W(n));
					}), J(e, r);
				}, c = (e) => {
					var t = _o(), r = R(t), i = (e) => {
						J(e, mo());
					}, a = /* @__PURE__ */ N(() => ae(W(n))), o = (e) => {
						J(e, ho());
					}, s = /* @__PURE__ */ N(() => W(n).flags?.some((e) => e.label === "no PDF")), c = (e) => {
						J(e, go());
					};
					X(r, (e) => {
						W(a) ? e(i) : W(s) ? e(o, 1) : e(c, -1);
					}), O(t), J(e, t);
				}, l = (e) => {
					let t = /* @__PURE__ */ N(() => ie(W(n), W(r)));
					var i = vo(), a = z(i, !0);
					V(() => {
						Q(i, 1, `c-${W(r).id ?? ""}`, "svelte-7gk24t"), $(i, "title", W(t) || void 0), Y(a, W(t));
					}), J(e, i);
				};
				X(a, (e) => {
					W(r).id === "title" ? e(s) : W(r).id === "pdf" ? e(c, 1) : e(l, -1);
				}), J(e, i);
			}), O(r), V((e) => {
				i = Q(r, 1, "trow svelte-7gk24t", null, i, { sel: e }), $(r, "data-pick", W(n).id), $(r, "draggable", t.source.regroup ? "true" : void 0);
			}, [() => We(W(n))]), Dr("dragstart", r, (e) => Be(e, W(n))), K("click", r, (e) => qe(e, W(n))), K("dblclick", r, () => t.source.open?.(W(n))), K("contextmenu", r, (e) => void Je(e, W(n))), J(e, r);
		}), O(d), O(a), V(() => {
			Y(i, W(b)), Y(c, t.source.title);
		}), J(e, n);
	}, zt = (e) => {
		var r = Ir();
		Z(sn(r), 19, () => W(xe), (e) => e.id, (e, n, r) => {
			var i = Oo(), a = sn(i), s = (e) => {
				let t = /* @__PURE__ */ N(() => Ce(be(W(n))));
				var r = So(), i = R(r);
				Pa(i, {
					name: "server",
					size: 14
				});
				var a = B(i), o = z(a), s = B(a, 2), c = z(s, !0), l = B(s, 2), u = (e) => {
					var n = xo(), r = R(n);
					Pa(B(r), {
						name: "external-link",
						size: 12
					}), O(n), V(() => Y(r, `${W(t).label ?? ""} `)), K("click", n, () => void Ae(W(t).run)), J(e, n);
				};
				X(l, (e) => {
					W(t) && e(u);
				}), O(r), V((e, t) => {
					Y(o, `From ${e ?? ""}`), Y(c, t);
				}, [() => be(W(n)), () => W(xe).filter((e) => be(e) === be(W(n))).length]), J(e, r);
			}, c = /* @__PURE__ */ N(() => be(W(n)) && be(W(n)) !== be(W(xe)[W(r) - 1]));
			X(a, (e) => {
				W(c) && e(s);
			});
			var l = B(a, 2), u = (e) => {
				var r = wo();
				let i;
				var a = R(r);
				za(a, {
					get kandinsky() {
						return t.kandinsky;
					},
					get cover() {
						return W(n).cover;
					},
					get title() {
						return W(n).title;
					}
				});
				var s = B(a, 2), c = (e) => {
					var t = eo();
					let r;
					V((e) => {
						$(t, "aria-label", `${e ?? ""} %`), r = _i(t, "", r, { "--p": W(n).progress });
					}, [() => Math.round(W(n).progress * 100)]), J(e, t);
				};
				X(s, (e) => {
					W(n).progress && e(c);
				});
				var l = B(s, 2);
				ii(l, () => o(W(n).title), !0), O(l);
				var u = B(l, 2), d = (e) => {
					var t = Co(), r = z(t, !0);
					V(() => Y(r, W(n).sub)), J(e, t);
				};
				X(u, (e) => {
					W(n).sub && e(d);
				}), O(r), V((e) => {
					i = Q(r, 1, "card svelte-7gk24t", null, i, { sel: e }), $(r, "data-pick", W(n).id), $(r, "draggable", t.source.regroup ? "true" : void 0), $(r, "title", W(n).sub);
				}, [() => We(W(n))]), Dr("dragstart", r, (e) => Be(e, W(n))), K("click", r, (e) => qe(e, W(n))), K("dblclick", r, () => t.source.open?.(W(n))), K("contextmenu", r, (e) => void Je(e, W(n))), J(e, r);
			}, d = (e) => {
				var r = Do();
				let i;
				var a = R(r);
				ii(a, () => o(W(n).title), !0), O(a);
				var s = B(a, 2), c = (e) => {
					var t = Co(), r = z(t, !0);
					V(() => Y(r, W(n).sub)), J(e, t);
				};
				X(s, (e) => {
					W(n).sub && e(c);
				});
				var l = B(s, 2), u = (e) => {
					var t = Eo();
					Z(t, 21, () => W(n).flags, (e) => e.label, (e, t) => {
						var n = To();
						let r;
						var i = z(n, !0);
						V(() => {
							r = Q(n, 1, "flag svelte-7gk24t", null, r, { red: W(t).tone === "red" }), Y(i, W(t).label);
						}), J(e, n);
					}), O(t), J(e, t);
				};
				X(l, (e) => {
					W(n).flags?.length && e(u);
				});
				var d = B(l, 2), f = (e) => {
					var t = eo();
					let r;
					V((e) => {
						$(t, "aria-label", `${e ?? ""} %`), r = _i(t, "", r, { "--p": W(n).progress });
					}, [() => Math.round(W(n).progress * 100)]), J(e, t);
				};
				X(d, (e) => {
					W(n).progress && e(f);
				}), O(r), V((e) => {
					i = Q(r, 1, "row svelte-7gk24t", null, i, { sel: e }), $(r, "data-pick", W(n).id), $(r, "draggable", t.source.regroup ? "true" : void 0);
				}, [() => We(W(n))]), Dr("dragstart", r, (e) => Be(e, W(n))), K("click", r, (e) => qe(e, W(n))), K("dblclick", r, () => t.source.open?.(W(n))), K("contextmenu", r, (e) => void Je(e, W(n))), J(e, r);
			};
			X(l, (e) => {
				W(x) === "covers" ? e(u) : e(d, -1);
			}), J(e, i);
		}, (e) => {
			var r = Ao(), a = R(r), o = z(a, !0), c = B(a, 2), l = (e) => {
				var r = ko(), a = R(r), o = (e) => {
					var n = Qa(), r = z(n, !0);
					V(() => Y(r, t.source.setup.label)), K("click", n, () => void Ae(async () => {
						await t.source.setup?.run(), await oe();
					})), J(e, n);
				};
				X(a, (e) => {
					t.source.setup && e(o);
				}), Z(B(a, 2), 17, () => W(i).emptyActions ?? [], (e) => e.label, (e, t) => {
					n(e, () => W(t));
				}), O(r), J(e, r);
			};
			X(c, (e) => {
				!W(s).length && (t.source.setup || W(i).emptyActions?.length) && e(l);
			}), O(r), V((e) => Y(o, e), [() => W(s).length ? "Nothing matches." : t.source.homes?.length ? `Nothing of yours yet. What is on ${t.source.homes.map((e) => e.from).join(" or ")} is in its own tab (the button above); a thing comes here once you read it or write about it.` : t.source.empty]), J(e, r);
		}), J(e, r);
	};
	X(Lt, (e) => {
		W(x) === "table" && W(xe).length ? e(Rt) : e(zt, -1);
	}), O(Ft), Gi(Ft, (e) => S = e, () => S), oi(Ft, (e, t) => va?.(e, t), () => ({ pick: Xe }));
	var Bt = B(Ft, 2), Vt = (e) => {
		var r = No(), i = R(r), a = z(i), s = B(i, 2), c = R(s);
		Z(c, 17, () => W(j).slice(0, 12), (e) => e.id, (e, t) => {
			var n = jo();
			ii(n, () => o(W(t).title), !0), O(n), J(e, n);
		});
		var l = B(c), u = (e) => {
			var t = Mo(), n = z(t);
			V(() => Y(n, `and ${W(j).length - 12} more`)), J(e, t);
		};
		X(l, (e) => {
			W(j).length > 12 && e(u);
		}), O(s);
		var d = B(s, 2), f = R(d);
		Z(f, 17, () => W(Ze), (e) => e.label, (e, t) => {
			n(e, () => W(t));
		});
		var p = B(f);
		O(d), O(r), V(() => Y(a, `${W(j).length ?? ""} ${t.source.noun ?? ""} picked`)), K("click", p, () => I(A, W(w) ? [W(w).id] : [], !0)), J(e, r);
	}, Ht = (e) => {
		var i = rs(), a = sn(i), s = (e) => {
			var t = Po();
			K("click", t, () => I(_, null)), J(e, t);
		};
		X(a, (e) => {
			W(E) && e(s);
		});
		var c = B(a, 2), l = R(c), u = (e) => {
			var t = Fo();
			Pa(R(t), {
				name: "close",
				size: 16
			}), O(t), K("click", t, () => I(_, null)), J(e, t);
		};
		X(l, (e) => {
			W(E) && e(u);
		});
		var d = B(l, 2), p = (e) => {
			var t = Bo(), n = R(t);
			Z(n, 17, () => W(k).def.fields, (e) => e.key, (e, t) => {
				var n = zo();
				let r;
				var i = R(n, !0), a = B(i), o = (e) => {
					var n = Io(), r = z(n, !0);
					V(() => Y(r, W(t).hint)), J(e, n);
				};
				X(a, (e) => {
					W(t).hint && e(o);
				});
				var s = B(a, 2), c = (e) => {
					var n = Lo();
					rt(n), V(() => $(n, "rows", W(t).rows)), zi(n, () => W(k).values[W(t).key], (e) => W(k).values[W(t).key] = e), J(e, n);
				}, l = (e) => {
					var n = Ro();
					Ni(n), zi(n, () => W(k).values[W(t).key], (e) => W(k).values[W(t).key] = e), J(e, n);
				};
				X(s, (e) => {
					W(t).rows ? e(c) : e(l, -1);
				}), O(n), V(() => {
					r = Q(n, 1, "svelte-7gk24t", null, r, { half: W(t).half }), Y(i, W(t).label);
				}), J(e, n);
			});
			var r = B(n, 2), i = B(R(r));
			O(r), O(t), Dr("submit", t, (e) => {
				e.preventDefault(), je();
			}), K("keydown", t, (e) => {
				e.key === "Escape" && (e.stopPropagation(), I(k, null));
			}), K("click", i, () => I(k, null)), J(e, t);
		};
		X(d, (e) => {
			W(k) && e(p);
		});
		var m = B(d, 2), g = (e) => {
			var t = Vo(), n = z(t, !0);
			V(() => Y(n, W(D).kind)), J(e, t);
		};
		X(m, (e) => {
			W(D).kind && e(g);
		});
		var v = B(m, 2);
		ii(v, () => o(W(D).title), !0), O(v);
		var y = B(v, 2);
		Z(y, 17, () => W(D).lines ?? [], Yr, (e, t) => {
			var n = Ho(), r = z(n, !0);
			V(() => {
				Q(n, 1, ui(W(t).muted ? "venue" : "authors"), "svelte-7gk24t"), Y(r, W(t).text);
			}), J(e, n);
		});
		var b = B(y, 2), x = R(b);
		Z(x, 17, () => W(D).actions.filter((e) => !e.more), (e) => e.label, (e, t) => {
			n(e, () => W(t));
		});
		var ee = B(x, 2), te = (e) => {
			{
				let t = /* @__PURE__ */ N(() => W(D).actions.filter((e) => e.more));
				r(e, () => "More", () => W(t));
			}
		}, S = /* @__PURE__ */ N(() => W(D).actions.some((e) => e.more));
		X(ee, (e) => {
			W(S) && e(te);
		}), O(b);
		var ne = B(b, 2), re = (e) => {
			var n = Ko();
			let r;
			var i = R(n), a = (e) => {
				var n = Uo();
				Jr(R(n), () => W(w).id, (e) => {
					za(e, {
						get kandinsky() {
							return t.kandinsky;
						},
						get cover() {
							return W(w).cover;
						},
						get title() {
							return W(w).title;
						},
						big: !0
					});
				}), O(n), J(e, n);
			};
			X(i, (e) => {
				W(w).cover && e(a);
			});
			var o = B(i, 2), s = (e) => {
				var t = Go();
				Z(t, 21, () => W(D).fields, ([e, t]) => e, (e, t) => {
					var n = /* @__PURE__ */ N(() => h(W(t), 2));
					let r = () => W(n)[0], i = () => W(n)[1];
					var a = Wo(), o = sn(a), s = z(o, !0), c = z(B(o), !0);
					V(() => {
						Y(s, r()), Y(c, i());
					}), J(e, a);
				}), O(t), J(e, t);
			};
			X(o, (e) => {
				W(D).fields?.length && e(s);
			}), O(n), V(() => r = Q(n, 1, "facts svelte-7gk24t", null, r, { pic: !!W(w).cover })), J(e, n);
		};
		X(ne, (e) => {
			(W(w).cover || W(D).fields?.length) && e(re);
		});
		var ie = B(ne, 2), ae = (e) => {
			var t = qo(), n = R(t), r = z(n, !0);
			Z(B(n, 2), 17, () => W(D).choice.options, (e) => e.label, (e, t) => {
				var n = Ka();
				let r;
				var i = z(n, !0);
				V(() => {
					r = Q(n, 1, "chip svelte-7gk24t", null, r, { on: W(t).on }), $(n, "aria-checked", W(t).on), Y(i, W(t).label);
				}), K("click", n, () => void Ae(W(t).run)), J(e, n);
			}), O(t), V(() => {
				$(t, "aria-label", W(D).choice.label), Y(r, W(D).choice.label);
			}), J(e, t);
		};
		X(ie, (e) => {
			W(D).choice && e(ae);
		});
		var oe = B(ie, 2), se = (e) => {
			var t = Yo();
			Z(t, 21, () => W(D).links, (e) => e.url, (e, t) => {
				var n = Jo(), r = R(n);
				Pa(r, {
					name: "link",
					size: 13
				});
				var i = B(r);
				O(n), V(() => {
					$(n, "href", W(t).url), Y(i, ` ${W(t).label ?? ""}`);
				}), J(e, n);
			}), O(t), J(e, t);
		};
		X(oe, (e) => {
			W(D).links?.length && e(se);
		});
		var ce = B(oe, 2), le = (e) => {
			var t = Qo(), n = R(t);
			Z(n, 16, () => W(w).groups ?? [], (e) => e, (e, t) => {
				var n = Xo(), r = R(n);
				Pa(r, {
					name: "folder",
					size: 12
				});
				var i = B(r, 1, !0);
				O(n), V(() => Y(i, t)), K("click", n, () => I(f, {
					kind: "group",
					name: t
				}, !0)), J(e, n);
			}), Z(B(n, 2), 16, () => W(w).tags ?? [], (e) => e, (e, t) => {
				var n = Zo(), r = z(n);
				V(() => Y(r, `#${t ?? ""}`)), K("click", n, () => I(f, {
					kind: "tag",
					name: t
				}, !0)), J(e, n);
			}), O(t), J(e, t);
		};
		X(ce, (e) => {
			(W(w).groups?.length || W(w).tags?.length) && e(le);
		});
		var ue = B(ce, 2), de = (e) => {
			var t = $o(), n = sn(t), r = z(n, !0), i = z(B(n), !0);
			V(() => {
				Y(r, W(D).body.title), Y(i, W(D).body.text);
			}), J(e, t);
		};
		X(ue, (e) => {
			W(D).body && e(de);
		});
		var fe = B(ue, 2), pe = (e) => {
			var t = es(), n = B(sn(t)), r = z(n, !0), i = B(n);
			V(() => Y(r, W(D).notes.text)), K("click", i, () => W(D)?.notes?.open()), J(e, t);
		};
		X(fe, (e) => {
			W(D).notes && e(pe);
		});
		var me = B(fe, 2), he = (e) => {
			var t = ns();
			Jr(R(t), () => W(w).note, (e) => {
				var t = ts();
				oi(t, (e, t) => M?.(e, t), () => W(w).note), J(e, t);
			}), O(t), J(e, t);
		};
		X(me, (e) => {
			W(w).note && e(he);
		}), O(c), J(e, i);
	}, Ut = (e) => {
		var n = is(), r = R(n), i = R(r);
		Oe(), O(r), O(n), V(() => Y(i, `Pick one of the ${t.source.noun ?? ""} to see it here.`)), J(e, n);
	};
	X(Bt, (e) => {
		W(j).length > 1 ? e(Vt) : W(De) && W(D) ? e(Ht, 1) : !W(E) && W(s).length && e(Ut, 2);
	}), O(jt), O(tt), V(() => {
		nt = Q(tt, 1, "library svelte-7gk24t", null, nt, {
			dragging: W(Ie),
			narrow: W(E)
		}), $(tt, "aria-label", t.source.title), $(tt, "data-source", t.source.id), Y(ut, t.source.title), Y(dt, `${(W(ve).length === W(s).length ? W(s).length : `${W(ve).length} / ${W(s).length}`) ?? ""} ${t.source.noun ?? ""}`), $(xt, "aria-label", t.source.search), $(xt, "placeholder", t.source.search), Mt = Q(jt, 1, "body svelte-7gk24t", null, Mt, { bare: !W(se).length && !W(me).length }), It = Q(Ft, 1, "list svelte-7gk24t", null, It, {
			covers: W(x) === "covers",
			"table-mode": W(x) === "table",
			"empty-list": !W(s).length
		});
	}), K("keydown", tt, $e), Dr("dragover", tt, (e) => {
		t.source.drop && e.dataTransfer?.types.includes("Files") && (e.preventDefault(), I(Ie, !0));
	}), Dr("dragleave", tt, (e) => {
		e.currentTarget === e.target && I(Ie, !1);
	}), Dr("drop", tt, Le), zi(xt, () => W(l), (e) => I(l, e)), Ui(tt, "clientWidth", (e) => I(Ee, e)), J(e, tt), Ke();
}
Or([
	"click",
	"focusout",
	"keydown",
	"dblclick",
	"contextmenu"
]);
//#endregion
//#region plugins/beta/catalog/ui/src/Libraries.svelte
var cs = /* @__PURE__ */ q("<button role=\"tab\"><!> </button>"), ls = /* @__PURE__ */ q("<span class=\"apart svelte-1hozhyt\" aria-hidden=\"true\"></span><span class=\"label svelte-1hozhyt\">On your servers</span> <!>", 1), us = /* @__PURE__ */ q("<div class=\"which svelte-1hozhyt\" role=\"tablist\" aria-label=\"Libraries\"><!> <!></div>"), ds = /* @__PURE__ */ q("<p class=\"none svelte-1hozhyt\">No library in this vault yet. Show a folder as a library from its menu in the file explorer (“Show as a library”), or add one in Settings → Libraries.</p>"), fs = /* @__PURE__ */ q("<p class=\"none svelte-1hozhyt\"> </p>"), ps = /* @__PURE__ */ q("<div class=\"libraries svelte-1hozhyt\"><!> <!></div>"), ms = {
	hash: "svelte-1hozhyt",
	code: ".libraries.svelte-1hozhyt {display:flex;flex-direction:column;height:100%;min-height:0;}.which.svelte-1hozhyt {display:flex;gap:3px;padding:3px clamp(8px, 3%, 40px) 0;overflow-x:auto;flex:none;border-bottom:1px solid var(--border);}.which.svelte-1hozhyt button:where(.svelte-1hozhyt) {display:inline-flex;align-items:center;gap:7px;padding:9px 10px 8px;border:0;background:none;color:var(--text-muted);border-bottom:2px solid transparent;border-radius:0;white-space:nowrap;font:inherit;cursor:pointer;}.which.svelte-1hozhyt button:where(.svelte-1hozhyt):hover {color:var(--text);}.which.svelte-1hozhyt button.on:where(.svelte-1hozhyt) {color:var(--journal-green, var(--accent));border-bottom-color:currentColor;}.which.svelte-1hozhyt .apart:where(.svelte-1hozhyt) {flex:none;width:1px;margin:6px 6px 8px;background:var(--border-strong);}.which.svelte-1hozhyt .label:where(.svelte-1hozhyt) {flex:none;align-self:center;padding:0 4px 2px;color:var(--text-faint);font-size:calc(11px * var(--ui-scale, 1));text-transform:uppercase;letter-spacing:.06em;white-space:nowrap;}.libraries.svelte-1hozhyt > :last-child {flex:1;min-height:0;}.none.svelte-1hozhyt {padding:28px clamp(14px, 3.5%, 44px);color:var(--text-muted);}"
};
function hs(e, t) {
	Ge(t, !0), ai(e, ms);
	let n = "kandinsky.libraries.last", r = /* @__PURE__ */ F(G(() => t.kandinsky.libraries.list())), i = /* @__PURE__ */ N(() => pa(W(r))), a = /* @__PURE__ */ N(() => W(i).filter((e) => !e.from)), o = /* @__PURE__ */ N(() => W(i).filter((e) => e.from)), s = /* @__PURE__ */ F(L(G(() => t.kandinsky.anchor) || Xi(n, "")));
	Yi(() => {
		let e = t.kandinsky.libraries.onChange((e) => I(r, e)), n = t.kandinsky.pane?.onAnchor((e) => I(s, e, !0));
		return () => {
			e(), n?.();
		};
	});
	let c = /* @__PURE__ */ N(() => W(i).find((e) => e.id === W(s) || e.members?.includes(W(s))) ?? W(i)[0]), l = /* @__PURE__ */ F(null), u = /* @__PURE__ */ F("");
	yn(() => {
		let e = W(c);
		if (I(l, null), I(u, ""), !e) return;
		Zi(n, e.id);
		let t = !0;
		return Promise.resolve(e.source()).then((e) => {
			t && I(l, e, !0);
		}, (n) => {
			t && I(u, `${e.title}: ${Qi(n)}`);
		}), () => {
			t = !1;
		};
	});
	var f = ps();
	{
		let e = (e, t = d) => {
			var n = cs();
			let r;
			var i = R(n);
			Pa(i, {
				get name() {
					return t().icon;
				},
				size: 14
			});
			var a = B(i, 1, !0);
			O(n), V(() => {
				$(n, "aria-selected", t() === W(c)), r = Q(n, 1, "svelte-1hozhyt", null, r, { on: t() === W(c) }), Y(a, t().title);
			}), K("click", n, () => I(s, t().id, !0)), J(e, n);
		};
		var p = R(f), m = (t) => {
			var n = us(), r = R(n);
			Z(r, 17, () => W(a), (e) => e.id, (t, n) => {
				e(t, () => W(n));
			});
			var i = B(r, 2), s = (t) => {
				var n = ls();
				Z(B(sn(n), 3), 17, () => W(o), (e) => e.id, (t, n) => {
					e(t, () => W(n));
				}), J(t, n);
			};
			X(i, (e) => {
				W(o).length && e(s);
			}), O(n), J(t, n);
		};
		X(p, (e) => {
			W(i).length > 1 && e(m);
		});
		var h = B(p, 2), g = (e) => {
			J(e, ds());
		}, _ = (e) => {
			var t = fs(), n = z(t, !0);
			V(() => Y(n, W(u))), J(e, t);
		}, v = (e) => {
			var n = Ir();
			Jr(sn(n), () => W(l), (e) => {
				ss(e, {
					get kandinsky() {
						return t.kandinsky;
					},
					get source() {
						return W(l);
					}
				});
			}), J(e, n);
		};
		X(h, (e) => {
			W(c) ? W(u) ? e(_, 1) : W(l) && e(v, 2) : e(g);
		}), O(f);
	}
	J(e, f), Ke();
}
Or(["click"]);
//#endregion
//#region plugins/beta/catalog/ui/src/view.ts
function gs(e, t) {
	e.style.height = "100%";
	let n = Vr(hs, {
		target: e,
		props: { kandinsky: t }
	});
	return () => void Gr(n);
}
function _s(e, t, n) {
	e.style.height = "100%";
	let r = Vr(ss, {
		target: e,
		props: {
			kandinsky: n,
			source: t
		}
	});
	return () => void Gr(r);
}
//#endregion
export { gs as default, _s as mountLibrary };
