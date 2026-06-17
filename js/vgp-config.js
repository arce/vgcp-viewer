// ── Polyfills para WebKit antiguo (AndroidTV) ─────────────────────────────

// Map polyfill — requerido por vgp-engine.js
if (typeof Map === 'undefined' || typeof Map.prototype.forEach === 'undefined') {
  var _VGPMap = function() { this._k = []; this._v = []; this.size = 0; };
  _VGPMap.prototype._idx = function(k) { for (var i = 0; i < this._k.length; i++) if (this._k[i] === k) return i; return -1; };
  _VGPMap.prototype.set = function(k, v) { var i = this._idx(k); if (i >= 0) { this._v[i] = v; } else { this._k.push(k); this._v.push(v); this.size++; } return this; };
  _VGPMap.prototype.get = function(k) { var i = this._idx(k); return i >= 0 ? this._v[i] : undefined; };
  _VGPMap.prototype.has = function(k) { return this._idx(k) >= 0; };
  _VGPMap.prototype.delete = function(k) { var i = this._idx(k); if (i >= 0) { this._k.splice(i, 1); this._v.splice(i, 1); this.size--; return true; } return false; };
  _VGPMap.prototype.clear = function() { this._k = []; this._v = []; this.size = 0; };
  _VGPMap.prototype.forEach = function(fn) { for (var i = 0; i < this._k.length; i++) fn(this._v[i], this._k[i], this); };
  window.Map = _VGPMap;
}

// POLYFILL: Soporte manual para AbortController en WebKits antiguos
if (typeof AbortController === 'undefined') {
  window.AbortController = function() {
    this.signal = { aborted: false, _listeners: [] };
    this.abort = function() {
      this.signal.aborted = true;
      for (var i = 0; i < this.signal._listeners.length; i++) {
        if (typeof this.signal._listeners[i] === 'function') {
          this.signal._listeners[i]();
        }
      }
    };
  };
}

var globalScope = (typeof window !== 'undefined') ? window : (typeof globalThis !== 'undefined' ? globalThis : this);

var sessionId = 'default';
try {
  if (typeof URLSearchParams !== 'undefined' && globalScope.location && globalScope.location.search) {
    sessionId = new URLSearchParams(globalScope.location.search).get('session') || 'default';
  } else if (globalScope.location && globalScope.location.search) {
    var match = globalScope.location.search.match(/[?&]session=([^&#]*)/);
    if (match) sessionId = decodeURIComponent(match[1]);
  }
} catch (e) {
  console.warn('VGP Config: Could not parse session ID from URL, using default.', e);
}

globalScope.CONFIG = {
  apiUrl: 'http://192.168.0.3:8888/server/vgp.php',
  initialInterval: 500,
  minInterval: 200,
  maxInterval: 30000,
  decreaseFactor: 0.8,
  increaseFactor: 1.2,
  maxInactivityReset: 300000,
  requestTimeout: 10000,
  sessionId: sessionId
};

if (typeof globalScope.document === 'undefined') {
  Object.defineProperty(globalScope, 'document', {
    value: {
      hidden: false,
      visibilityState: 'visible',
      addEventListener: function() {},
      removeEventListener: function() {},
      getElementById: function() { return null; }
    },
    writable: true,
    configurable: true
  });
}