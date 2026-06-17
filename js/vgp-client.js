var VGPClient = (function() {

  // Primitive element commands — while inside a SYM context, these are collected
  // into the symbol definition instead of being rendered to the main scene.
  var PRIMITIVE_ELEM_CMDS = {
    'RCT': 1, 'CIR': 1, 'ELL': 1, 'LIN': 1, 'PAT': 1,
    'PGN': 1, 'PLN': 1, 'TXT': 1, 'IMG': 1, 'GRP': 1
  };

  function VGPClient(apiUrl, engine) {
    this.apiUrl       = apiUrl;
    this.engine       = engine;
    this.timer        = null;
    this.xhrPoll      = null;
    this._abortTimer  = null;
    this.isPolling    = false;
    this.setSession(CONFIG.sessionId);
  }

  // ── Session ──────────────────────────────────────────────────────────────

  VGPClient.prototype.setSession = function(sessionId) {
    this.sessionId        = sessionId;
    this.lastId           = 0;
    this.commandCount     = 0;
    this.consecutiveEmpty = 0;
    this.currentInterval  = CONFIG.initialInterval;
    this.lastActivityTime = Date.now();
    if (this.engine && typeof this.engine.rst === 'function') {
      this.engine.rst();
    }
  };

  // ── Polling lifecycle ─────────────────────────────────────────────────────

  VGPClient.prototype.start = function() {
    if (this.isPolling) return this;
    this.poll();
    return this;
  };

  VGPClient.prototype.stop = function() {
    if (this.timer)      { clearTimeout(this.timer); this.timer = null; }
    if (this._abortTimer){ clearTimeout(this._abortTimer); this._abortTimer = null; }
    if (this.xhrPoll)    { try { this.xhrPoll.abort(); } catch (e) {} this.xhrPoll = null; }
    this.isPolling = false;
  };

  VGPClient.prototype.resetPolling = function(newInterval) {
    this.stop();
    this.currentInterval  = newInterval || CONFIG.initialInterval;
    this.consecutiveEmpty = 0;
    this.start();
  };

  VGPClient.prototype.poll = function() {
    var self = this;
    if (self.isPolling) return;
    self.isPolling = true;

    var url = self.apiUrl +
      '?poll=1&last_id=' + self.lastId +
      '&session='        + self.sessionId +
      '&_='              + Date.now();

    self._request(url,
      function(data) {
        if (data && data.commands && data.commands.length > 0) {
          for (var i = 0; i < data.commands.length; i++) {
            if (data.commands[i].command) {
              self.processCommand(data.commands[i].command);
              self.commandCount++;
            }
          }
          self.lastId           = data.lastId;
          self.lastActivityTime = Date.now();
          self.consecutiveEmpty = 0;
          self.adjustInterval(false);
        } else {
          self.consecutiveEmpty++;
          var inactiveTime = Date.now() - self.lastActivityTime;
          if (inactiveTime > CONFIG.maxInactivityReset && self.consecutiveEmpty > 50) {
            self.currentInterval  = CONFIG.initialInterval;
            self.consecutiveEmpty = 0;
          } else {
            self.adjustInterval(true);
          }
        }
        self.isPolling = false;
        self.scheduleNextPoll();
      },
      function(error) {
        if (error && error.name !== 'AbortError') {
          self.currentInterval = Math.min(CONFIG.maxInterval, self.currentInterval * 2);
        }
        console.warn('VGP Client: request error', error ? error.message : '');
        self.isPolling = false;
        self.scheduleNextPoll();
      }
    );
  };

  VGPClient.prototype.scheduleNextPoll = function() {
    var self = this;
    if (self.timer === null) {
      self.timer = setTimeout(function() {
        self.timer = null;
        self.poll();
      }, self.currentInterval);
    }
  };

  VGPClient.prototype.adjustInterval = function(noChanges) {
    var factor = noChanges ? CONFIG.increaseFactor : CONFIG.decreaseFactor;
    var limit  = noChanges ? CONFIG.maxInterval    : CONFIG.minInterval;
    this.currentInterval = Math.round(
      Math[noChanges ? 'min' : 'max'](limit, this.currentInterval * factor)
    );
  };

  // ── HTTP transport (fetch + XHR fallback) ─────────────────────────────────

  VGPClient.prototype._request = function(url, onSuccess, onError) {
    var self = this;

    if (typeof fetch !== 'undefined') {
      // Modern path: fetch + optional AbortController timeout
      var fetchOptions = { cache: 'no-store' };

      if (typeof AbortController !== 'undefined') {
        var controller = new AbortController();
        fetchOptions.signal = controller.signal;
        self._abortTimer = setTimeout(function() {
          try { controller.abort(); } catch (e) {}
        }, CONFIG.requestTimeout);
      }

      fetch(url, fetchOptions)
        .then(function(response) {
          if (self._abortTimer) { clearTimeout(self._abortTimer); self._abortTimer = null; }
          if (!response.ok) throw new Error('HTTP ' + response.status);
          return response.json();
        })
        .then(onSuccess)
        .catch(function(err) {
          if (self._abortTimer) { clearTimeout(self._abortTimer); self._abortTimer = null; }
          onError(err);
        });

    } else {
      // Fallback: XMLHttpRequest for old WebKit (AndroidTV without fetch)
      var xhr = new XMLHttpRequest();
      self.xhrPoll = xhr;
      xhr.open('GET', url, true);
      xhr.timeout = CONFIG.requestTimeout;

      xhr.onreadystatechange = function() {
        if (xhr.readyState !== 4) return;
        self.xhrPoll = null;
        if (xhr.status >= 200 && xhr.status < 300) {
          try   { onSuccess(JSON.parse(xhr.responseText)); }
          catch (e) { onError(e); }
        } else {
          onError(new Error('HTTP ' + (xhr.status || 0)));
        }
      };
      xhr.ontimeout = function() { self.xhrPoll = null; onError(new Error('Timeout')); };
      xhr.onerror   = function() { self.xhrPoll = null; onError(new Error('Network error')); };
      xhr.send();
    }
  };

  // ── Command parsing ────────────────────────────────────────────────────────

  VGPClient.prototype.processCommand = function(line) {
    if (!line || !line.trim()) return;

    var clean = line.trim();
    var cmd   = clean.split(/\s+/)[0].toUpperCase();
    var params = {};

    // Parse key=value pairs — supports quoted values: key="..." key='...' key=bare
    var regex = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s]+))/g;
    var match;
    while ((match = regex.exec(clean)) !== null) {
      var key   = match[1];
      var value = match[2] !== undefined ? match[2]
                : match[3] !== undefined ? match[3]
                : match[4];
      // Keep strings as strings; convert purely numeric tokens to numbers
      params[key] = (value !== '' && !isNaN(value)) ? Number(value) : value;
    }

    this.executeCommand(cmd, params);
  };

  // ── Command dispatch ──────────────────────────────────────────────────────

  VGPClient.prototype.executeCommand = function(cmd, params) {
    if (!this.engine) return;

    // Any non-primitive-element command (except SYM which manages its own context)
    // implicitly closes an open symbol definition.
    if (!PRIMITIVE_ELEM_CMDS[cmd] && cmd !== 'SYM') {
      if (typeof this.engine.symEndContext === 'function') {
        this.engine.symEndContext();
      }
    }

    switch (cmd) {

      // ── Document structure ──────────────────────────────────────────────
      case 'VIEW':
        this.engine.viewport(params.w, params.h);
        break;

      case 'CLR':
        this.engine.clr();
        break;

      case 'RST':
        this.engine.rst();
        break;

      case 'BYE':
        this.stop();
        break;

      // ── Primitive elements ──────────────────────────────────────────────
      case 'RCT': this.engine.createElement('RCT', 'rect',     params); break;
      case 'CIR': this.engine.createElement('CIR', 'circle',   params); break;
      case 'ELL': this.engine.createElement('ELL', 'ellipse',  params); break;
      case 'LIN': this.engine.createElement('LIN', 'line',     params); break;
      case 'PAT': this.engine.createElement('PAT', 'path',     params); break;
      case 'PGN': this.engine.createElement('PGN', 'polygon',  params); break;
      case 'PLN': this.engine.createElement('PLN', 'polyline', params); break;
      case 'TXT': this.engine.createElement('TXT', 'text',     params); break;
      case 'IMG': this.engine.createElement('IMG', 'image',    params); break;
      case 'GRP': this.engine.createElement('GRP', 'g',        params); break;

      // ── Symbols ─────────────────────────────────────────────────────────
      case 'SYM':     this.engine.symDefine(params);  break;
      case 'SYM-DEL': this.engine.symDelete(params);  break;
      case 'USE':     this.engine.symUse(params);      break;

      // ── Attributes ──────────────────────────────────────────────────────
      case 'ATTR':
        if (params.id) this.engine.attr(params.id, params);
        break;

      case 'DEL':
        this.engine.del(params);
        break;

      // GET / EX — server→client query responses (§4.4.3–4); viewer is read-only, ignore.

      // ── Styles ──────────────────────────────────────────────────────────
      case 'STY':
        if (params.sel) this.engine.sty(params.sel, params);
        break;

      case 'STY-DEL':
        this.engine.styDel(params);
        break;

      // STY-GET — query response from server; ignore.

      // EVENT — server→client interaction notification; ignore (display-only client).

      default:
        break;
    }
  };

  return VGPClient;
})();
