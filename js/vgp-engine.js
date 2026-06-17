// String.prototype.startsWith polyfill
if (!String.prototype.startsWith) {
  String.prototype.startsWith = function(search, pos) {
    return this.substr(!pos || pos < 0 ? 0 : +pos, search.length) === search;
  };
}

// ── VGCP attribute mapping (abbreviated → SVG attribute name) ───────────────
var VGCP_ATTR_MAP = {
  'sw':  'stroke-width',
  'op':  'opacity',
  'tr':  'transform',
  'fs':  'font-size',
  'ff':  'font-family',
  'fw':  'font-weight',
  'ta':  'text-anchor',
  'w':   'width',
  'h':   'height',
  'pts': 'points'
};

// VGCP value mapping (abbreviated value → SVG value)
var VGCP_VALUE_MAP = {
  'ta': { 's': 'start',  'm': 'middle', 'e': 'end'    },
  'fw': { 'b': 'bold',   'n': 'normal'                }
};

// Keys that are structural (not SVG attributes)
var VGCP_SKIP_KEYS = { 'id': 1, 'grp': 1, 'pos': 1 };

// ── Transform expansion ─────────────────────────────────────────────────────
// Expands VGCP abbreviated functions: t() → translate(), r() → rotate(), s() → scale()
function expandTransform(str) {
  if (!str || str === 'none') return str;
  return String(str)
    .replace(/(^|\s)t\(/g,  '$1translate(')
    .replace(/(^|\s)r\(/g,  '$1rotate(')
    .replace(/(^|\s)s\(/g,  '$1scale(');
}

// ── Engine ──────────────────────────────────────────────────────────────────
var VGPEngine = (function() {

  function VGPEngine(containerId) {
    this.container     = document.getElementById(containerId);
    this.elements      = new Map();  // id → { node, type, svgTag }
    this.styleRules    = {};         // selector → { svgAttr: svgValue }
    this.symbols       = {};         // id → { vb, pr, elements: [] }
    this.currentSymbol = null;       // id string while inside SYM definition, else null
    this.width         = 800;
    this.height        = 600;
    this.initCanvas();
  }

  // ── Canvas ──────────────────────────────────────────────────────────────

  VGPEngine.prototype.initCanvas = function() {
    if (!this.container) return;
    this.container.innerHTML = '';
    this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.svg.setAttribute('width',   '100%');
    this.svg.setAttribute('height',  '100%');
    this.svg.setAttribute('viewBox', '0 0 ' + this.width + ' ' + this.height);
    this.svg.style.backgroundColor = '#000';
    this.container.appendChild(this.svg);
  };

  // VIEW — set viewport dimensions
  VGPEngine.prototype.viewport = function(w, h) {
    var width  = parseInt(w,  10);
    var height = parseInt(h, 10);
    if (!isNaN(width)  && width  > 0) this.width  = width;
    if (!isNaN(height) && height > 0) this.height = height;
    if (this.svg) {
      this.svg.setAttribute('viewBox', '0 0 ' + this.width + ' ' + this.height);
    }
  };

  // ── Internal helpers ─────────────────────────────────────────────────────

  VGPEngine.prototype._getParentNode = function(grpId) {
    if (!grpId || grpId === 'root') return this.svg;
    var el = this.elements.get(grpId);
    return (el && el.node) ? el.node : this.svg;
  };

  VGPEngine.prototype._mapValue = function(vgcpKey, value) {
    if (vgcpKey === 'tr') return expandTransform(String(value));
    var vm = VGCP_VALUE_MAP[vgcpKey];
    return (vm && vm[value] !== undefined) ? vm[value] : value;
  };

  // Apply VGCP params as attributes on an SVG node.
  // Handles: abbreviated key mapping, value mapping, txt→textContent, href dual-set.
  VGPEngine.prototype._setMappedAttrs = function(node, params) {
    for (var key in params) {
      if (!params.hasOwnProperty(key)) continue;
      var value = params[key];
      if (value === null || value === undefined) continue;
      if (VGCP_SKIP_KEYS[key]) continue;

      // txt → textContent (TXT elements)
      if (key === 'txt') {
        node.textContent = String(value);
        continue;
      }

      // href — set both href and xlink:href for old WebKit SVG
      if (key === 'href') {
        node.setAttribute('href', value);
        try {
          node.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', value);
        } catch (e) {}
        continue;
      }

      var svgKey = VGCP_ATTR_MAP[key] || key;
      var svgVal = this._mapValue(key, value);
      node.setAttribute(svgKey, svgVal);
    }
  };

  // Apply stored style rules to a node before inline attrs (lower CSS specificity).
  // Order: type selector < class selectors < ID selector.
  VGPEngine.prototype._applyStyleRules = function(node, vgcpType, className) {
    var self = this;
    var applyRule = function(rule) {
      for (var k in rule) {
        if (rule.hasOwnProperty(k)) node.setAttribute(k, rule[k]);
      }
    };

    if (self.styleRules[vgcpType]) applyRule(self.styleRules[vgcpType]);

    if (className) {
      var classes = String(className).split(' ');
      for (var i = 0; i < classes.length; i++) {
        var cls = '.' + classes[i].trim();
        if (cls.length > 1 && self.styleRules[cls]) applyRule(self.styleRules[cls]);
      }
    }

    var nodeId = node.getAttribute('id');
    if (nodeId && self.styleRules['#' + nodeId]) applyRule(self.styleRules['#' + nodeId]);
  };

  // ── Element creation ──────────────────────────────────────────────────────

  // Creates an SVG element for any VGCP primitive command (RCT, CIR, etc.).
  // If inside a SYM definition, collects the element instead of rendering it.
  VGPEngine.prototype.createElement = function(vgcpType, svgTag, params) {
    var id = params.id;
    if (!id) return false;

    // Collect into symbol definition if active
    if (this.currentSymbol !== null) {
      this.symbols[this.currentSymbol].elements.push({
        vgcpType: vgcpType, svgTag: svgTag, params: params
      });
      return true;
    }

    // Duplicate ID → update existing element
    if (this.elements.has(id)) {
      return this.attr(id, params);
    }

    var node = document.createElementNS('http://www.w3.org/2000/svg', svgTag);
    node.setAttribute('id', id);

    // Style rules first (presentation attributes, lower priority than inline)
    this._applyStyleRules(node, vgcpType, params.class);

    // Inline attributes (override style rules)
    this._setMappedAttrs(node, params);

    // Hierarchy: insert into correct parent at correct position
    var parent = this._getParentNode(params.grp);
    if (params.pos === 'f' && parent.firstChild) {
      parent.insertBefore(node, parent.firstChild);
    } else {
      parent.appendChild(node);
    }

    this.elements.set(id, { node: node, type: vgcpType, svgTag: svgTag });
    return true;
  };

  // ── ATTR ─────────────────────────────────────────────────────────────────

  VGPEngine.prototype.attr = function(id, params) {
    var element = this.elements.get(id);
    if (!element) return false;

    // If class is changing, re-apply style rules for the new class before inline attrs
    if (params.class !== undefined) {
      this._applyStyleRules(element.node, element.type, params.class);
    }

    this._setMappedAttrs(element.node, params);
    return true;
  };

  // ── DEL ──────────────────────────────────────────────────────────────────

  VGPEngine.prototype.del = function(params) {
    var id  = params.id;
    var all = params.all;

    if (all && all !== 'f') {
      // DEL all=t
      this.elements.forEach(function(el) {
        if (el && el.node && el.node.parentNode) el.node.parentNode.removeChild(el.node);
      });
      this.elements.clear();
    } else if (id) {
      var ids = String(id).split(',');
      for (var i = 0; i < ids.length; i++) {
        var tid = ids[i].trim();
        var el  = this.elements.get(tid);
        if (el && el.node && el.node.parentNode) el.node.parentNode.removeChild(el.node);
        this.elements.delete(tid);
      }
    }
    return true;
  };

  // ── CLR / RST ─────────────────────────────────────────────────────────────

  // CLR — remove all elements, keep style rules, symbols, and viewport
  VGPEngine.prototype.clr = function() {
    this.currentSymbol = null;
    this.elements.forEach(function(el) {
      if (el && el.node && el.node.parentNode) el.node.parentNode.removeChild(el.node);
    });
    this.elements.clear();
    return true;
  };

  // RST — full reset: elements + style rules + symbols + viewport back to 800×600
  VGPEngine.prototype.rst = function() {
    this.clr();
    this.styleRules    = {};
    this.symbols       = {};
    this.currentSymbol = null;
    this.viewport(800, 600);
    return true;
  };

  // Aliases used by vgp-main.js cleanup
  VGPEngine.prototype.clear = function() { return this.clr(); };
  VGPEngine.prototype.reset = function() { return this.rst(); };

  // ── STY ──────────────────────────────────────────────────────────────────

  // STY — create or update a style rule, then apply to matching existing elements.
  // Protocol-supported style properties: fill, stroke, sw, op, fs, ff, fw, ta.
  VGPEngine.prototype.sty = function(sel, params) {
    var rule = this.styleRules[sel] || {};
    for (var key in params) {
      if (!params.hasOwnProperty(key) || key === 'sel') continue;
      var svgKey = VGCP_ATTR_MAP[key] || key;
      rule[svgKey] = this._mapValue(key, params[key]);
    }
    this.styleRules[sel] = rule;

    // Apply to existing matching elements
    var self = this;
    this.elements.forEach(function(el) {
      if (self._matchesSelector(el, sel)) {
        for (var k in rule) {
          if (rule.hasOwnProperty(k)) el.node.setAttribute(k, rule[k]);
        }
      }
    });
    return true;
  };

  // STY-DEL — remove one or more style rules
  VGPEngine.prototype.styDel = function(params) {
    var sel = params.sel;
    var all = params.all;

    if (all && all !== 'f') {
      this.styleRules = {};
    } else if (sel) {
      var sels = String(sel).split(',');
      for (var i = 0; i < sels.length; i++) delete this.styleRules[sels[i].trim()];
    }
    return true;
  };

  VGPEngine.prototype._matchesSelector = function(el, sel) {
    if (!el || !el.node) return false;
    var first = sel.charAt(0);
    if (first === '#') {
      return el.node.id === sel.substring(1);
    } else if (first === '.') {
      var cls  = sel.substring(1);
      var attr = el.node.getAttribute('class') || '';
      var list = attr.split(' ');
      for (var i = 0; i < list.length; i++) {
        if (list[i] === cls) return true;
      }
      return false;
    } else {
      return el.type === sel;  // type selector: 'RCT', 'CIR', etc.
    }
  };

  // ── SYM ──────────────────────────────────────────────────────────────────

  // SYM — start or end a symbol definition context
  VGPEngine.prototype.symDefine = function(params) {
    var id = params.id;

    // SYM end  or  SYM (no id) → close current context
    if (!id || id === 'end') {
      this.currentSymbol = null;
      return true;
    }

    // Start new symbol (implicitly ends any previous symbol context)
    this.currentSymbol = id;
    this.symbols[id] = {
      vb:       params.vb  || '0 0 100 100',
      pr:       params.pr  || 'xMidYMid meet',
      elements: []
    };
    return true;
  };

  // Called by the client before any non-primitive-element command
  VGPEngine.prototype.symEndContext = function() {
    this.currentSymbol = null;
  };

  // SYM-DEL — remove symbol definition(s)
  VGPEngine.prototype.symDelete = function(params) {
    if (params.all && params.all !== 'f') {
      this.symbols = {};
    } else if (params.id) {
      delete this.symbols[params.id];
    }
    return true;
  };

  // USE — instantiate a symbol into the main element tree
  VGPEngine.prototype.symUse = function(params) {
    var id    = params.id;
    var symId = params.sym;
    if (!id || !symId) return false;

    var sym = this.symbols[symId];
    if (!sym) return false;

    // Build a <g> to hold the cloned symbol elements
    var g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.setAttribute('id', id);

    // Build transform: translate to (x,y), optionally scale to (w,h)
    var x  = parseFloat(params.x || 0) || 0;
    var y  = parseFloat(params.y || 0) || 0;
    var tr = 'translate(' + x + ',' + y + ')';

    if (params.w !== undefined || params.h !== undefined) {
      var vbParts = sym.vb ? sym.vb.split(/\s+/) : ['0', '0', '100', '100'];
      var vbW    = parseFloat(vbParts[2]) || 1;
      var vbH    = parseFloat(vbParts[3]) || 1;
      var scaleX = params.w !== undefined ? parseFloat(params.w) / vbW : 1;
      var scaleY = params.h !== undefined ? parseFloat(params.h) / vbH : scaleX;
      tr += ' scale(' + scaleX + ',' + scaleY + ')';
    }

    if (params.tr) tr += ' ' + expandTransform(String(params.tr));
    g.setAttribute('transform', tr);

    // Pass through presentational overrides (fill, stroke, class, etc.)
    var USE_SKIP = { id:1, sym:1, x:1, y:1, w:1, h:1, tr:1, grp:1, pos:1 };
    for (var key in params) {
      if (!params.hasOwnProperty(key) || USE_SKIP[key]) continue;
      var svgKey = VGCP_ATTR_MAP[key] || key;
      g.setAttribute(svgKey, this._mapValue(key, params[key]));
    }

    // Clone symbol elements (protocol: instances are copies, not live references)
    for (var i = 0; i < sym.elements.length; i++) {
      var def  = sym.elements[i];
      var node = document.createElementNS('http://www.w3.org/2000/svg', def.svgTag);
      if (def.params.id) node.setAttribute('id', def.params.id);
      this._applyStyleRules(node, def.vgcpType, def.params.class);
      this._setMappedAttrs(node, def.params);
      g.appendChild(node);
    }

    // Insert into hierarchy
    var parent = this._getParentNode(params.grp);
    if (params.pos === 'f' && parent.firstChild) {
      parent.insertBefore(g, parent.firstChild);
    } else {
      parent.appendChild(g);
    }

    this.elements.set(id, { node: g, type: 'USE', svgTag: 'g' });
    return true;
  };

  return VGPEngine;
})();
