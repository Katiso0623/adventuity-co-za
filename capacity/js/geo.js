/*
 * geo.js - Transverse Mercator (Krüger series) for Hartebeesthoek94 / WGS84
 * "Lo" systems used by the hydraulic models (central meridian e.g. 27°E, scale 1,
 * x = easting (negative west of CM), y = northing (negative in the south)).
 */
(function (root) {
  'use strict';
  const a = 6378137.0, f = 1 / 298.257223563;
  const n = f / (2 - f);
  const A = a / (1 + n) * (1 + n * n / 4 + n ** 4 / 64);
  const alpha = [
    n / 2 - 2 * n * n / 3 + 5 * n ** 3 / 16,
    13 * n * n / 48 - 3 * n ** 3 / 5,
    61 * n ** 3 / 240
  ];
  const beta = [
    n / 2 - 2 * n * n / 3 + 37 * n ** 3 / 96,
    n * n / 48 + n ** 3 / 15,
    17 * n ** 3 / 480
  ];
  const delta = [
    2 * n - 2 * n * n / 3 - 2 * n ** 3,
    7 * n * n / 3 - 8 * n ** 3 / 5,
    56 * n ** 3 / 15
  ];
  const d2r = Math.PI / 180;

  /** lat/lon (degrees) -> [x (easting), y (northing)] metres */
  function toTM(lat, lon, cm = 27, k0 = 1) {
    const phi = lat * d2r, lam = (lon - cm) * d2r;
    const e2n = 2 * Math.sqrt(n) / (1 + n);
    const t = Math.sinh(Math.atanh(Math.sin(phi)) - e2n * Math.atanh(e2n * Math.sin(phi)));
    const xi_ = Math.atan(t / Math.cos(lam));
    const eta_ = Math.atanh(Math.sin(lam) / Math.sqrt(1 + t * t));
    let xi = xi_, eta = eta_;
    for (let j = 1; j <= 3; j++) {
      xi += alpha[j - 1] * Math.sin(2 * j * xi_) * Math.cosh(2 * j * eta_);
      eta += alpha[j - 1] * Math.cos(2 * j * xi_) * Math.sinh(2 * j * eta_);
    }
    return [k0 * A * eta, k0 * A * xi];
  }

  /** [x, y] metres -> [lat, lon] degrees */
  function fromTM(x, y, cm = 27, k0 = 1) {
    const xi = y / (k0 * A), eta = x / (k0 * A);
    let xi_ = xi, eta_ = eta;
    for (let j = 1; j <= 3; j++) {
      xi_ -= beta[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
      eta_ -= beta[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
    }
    const chi = Math.asin(Math.sin(xi_) / Math.cosh(eta_));
    let phi = chi;
    for (let j = 1; j <= 3; j++) phi += delta[j - 1] * Math.sin(2 * j * chi);
    const lam = Math.atan(Math.sinh(eta_) / Math.cos(xi_));
    return [phi / d2r, cm + lam / d2r];
  }

  /** Central meridian from an ESRI WKT string (defaults to 27) */
  function cmFromWkt(wkt) {
    const m = /Central_Meridian"?\s*,\s*([-0-9.]+)/i.exec(wkt || '');
    return m ? Number(m[1]) : 27;
  }

  /** parse "-29.118, 26.174" / "29°07'05\"S 26°10'26\"E" style input -> [lat, lon] */
  function parseLatLon(s) {
    s = String(s || '').trim();
    const dms = /(\d+)[°\s]+(\d+)['\s]+([\d.]+)"?\s*([NS])[,\s]+(\d+)[°\s]+(\d+)['\s]+([\d.]+)"?\s*([EW])/i.exec(s);
    if (dms) {
      let lat = +dms[1] + dms[2] / 60 + dms[3] / 3600; if (/s/i.test(dms[4])) lat = -lat;
      let lon = +dms[5] + dms[6] / 60 + dms[7] / 3600; if (/w/i.test(dms[8])) lon = -lon;
      return [lat, lon];
    }
    const m = s.match(/-?\d+(\.\d+)?/g);
    if (!m || m.length < 2) return null;
    let lat = Number(m[0]), lon = Number(m[1]);
    // Accept "26.17, -29.11" order too (South Africa: lat is negative, lon ~16-33)
    if (lat > 0 && lon < 0) [lat, lon] = [lon, lat];
    if (lat > 0 && /S/i.test(s)) lat = -lat;
    return [lat, lon];
  }

  const api = { toTM, fromTM, cmFromWkt, parseLatLon };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Geo = api;
})(typeof self !== 'undefined' ? self : this);
