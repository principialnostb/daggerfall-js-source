// Large linear KF channels keep their on-disk float layout for playback.
export class PackedClipKeys {
  constructor(data, dim) {
    this.data = data;
    this.dim = dim;
    this.stride = dim + 1;
    this.length = data.length / this.stride;
    this.sorted = true;
    this.recentRight = 1;
    for (let i = 0; i < this.length; i++) {
      if (!Number.isFinite(this.timeAt(i)) || (i && this.timeAt(i) < this.timeAt(i - 1))) { this.sorted = false; break; }
    }
  }

  timeAt(index) {
    return this.data[index * this.stride];
  }

  lowerBound(time, lo = 0, hi = this.length) {
    while (lo < hi) {
      const mid = lo + Math.floor((hi - lo) / 2);
      if (this.timeAt(mid) < time) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  segment(time) {
    const last = this.length - 1;
    if (time <= this.timeAt(0)) return [0, 0, 0];
    if (time >= this.timeAt(last)) return [last, last, 0];
    // Forward, backward and interleaved reads all use the first key at or after time.
    let right = this.recentRight;
    if (!this.sorted || !(time > this.timeAt(right - 1) && time <= this.timeAt(right))) {
      if (this.sorted && right < last && time > this.timeAt(right) && time <= this.timeAt(right + 1)) right++;
      else if (this.sorted && right > 1 && time > this.timeAt(right - 2) && time <= this.timeAt(right - 1)) right--;
      else right = this.lowerBound(time, 1, last);
      this.recentRight = right;
    }
    const left = right - 1;
    const start = this.timeAt(left), span = this.timeAt(right) - start;
    return [left, right, span > 0 ? (time - start) / span : 0];
  }

  unpack() {
    return Array.from({ length: this.length }, (_, i) => {
      const offset = i * this.stride + 1;
      const values = this.data.subarray(offset, offset + this.dim);
      const value = this.dim === 1 ? values[0] : this.dim === 4 ? Array.from(values) : values.slice();
      return { time: this.timeAt(i), value };
    });
  }
}

// An editor or inspector may request and mutate the ordinary key objects.
// After that first access the expanded array owns playback for this channel.
export function exposeClipKeys(owner, key, keys) {
  if (!(keys instanceof PackedClipKeys)) return;
  Object.defineProperty(owner, 'packedKeys', { value: keys, writable: true, configurable: true });
  Object.defineProperty(owner, key, {
    enumerable: true, configurable: true,
    get() {
      const value = this.packedKeys.unpack();
      this[key] = value;
      return value;
    },
    set(value) {
      delete this.packedKeys;
      Object.defineProperty(this, key, { value, enumerable: true, writable: true, configurable: true });
    },
  });
}

export function clipKeyChannels(track) {
  const keysOf = group => group?.packedKeys ?? group?.keys;
  return [track.packedKeys ?? track.rotationKeys, keysOf(track.translations), keysOf(track.scales),
    ...(track.xyzRotations ?? []).map(keysOf)];
}

export function addClipKeyTimes(times, track, start, stop) {
  for (const keys of clipKeyChannels(track)) {
    if (keys instanceof PackedClipKeys) {
      for (let i = keys.sorted ? keys.lowerBound(start) : 0; i < keys.length; i++) {
        const time = keys.timeAt(i);
        if (keys.sorted && time > stop) break;
        if (Number.isFinite(time) && time >= start && time <= stop) times.add(time);
      }
    } else {
      for (const key of keys ?? []) if (Number.isFinite(key?.time) && key.time >= start && key.time <= stop) times.add(key.time);
    }
  }
}
