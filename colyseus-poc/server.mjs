import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import compression from 'compression';
import { Server, Room } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { Schema, MapSchema, defineTypes } from '@colyseus/schema';
import { randomBytes } from 'node:crypto';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 2570);
const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, 'data', 'rooms');
fs.mkdirSync(DATA_DIR, { recursive: true });

const ROOM = 'crossyear';
const BOX = { x: 0, z: 2.2, r: 2.35 };
const DOOR = { x: 0, z: -3.65, r: 2.25 };
const CAT_START = { x: 0.8, z: 0.8 };
const CAT_ITEM = { x: -0.9, z: 1.55 };
const CAT_DOOR = { x: 0.9, z: -3.15 };
const CAT_BEACH = { x: 0, z: -7.6 };

class Player extends Schema {}
defineTypes(Player, {
  name: 'string', x: 'number', z: 'number', r: 'number', seat: 'number', online: 'boolean',
});

class State extends Schema {}
defineTypes(State, {
  players: { map: Player },
  sharedA: 'boolean', sharedB: 'boolean', sharedDone: 'boolean',
  catState: 'string', catX: 'number', catZ: 'number', catR: 'number',
  doorOpen: 'boolean', message: 'string', revision: 'number',
});

function dist(ax, az, bx, bz) {
  return Math.hypot(ax - bx, az - bz);
}

function makeRoomId() {
  return randomBytes(4).toString('hex').toUpperCase();
}

class CrossyearRoom extends Room {
  onCreate() {
    this.maxClients = 2;
    this.autoDispose = false;
    this.setState(new State());
    this.state.players = new MapSchema();
    this.state.sharedA = false;
    this.state.sharedB = false;
    this.state.sharedDone = false;
    this.state.catState = 'guide';
    this.state.catX = CAT_START.x;
    this.state.catZ = CAT_START.z;
    this.state.catR = 0;
    this.state.doorOpen = false;
    this.state.message = '';
    this.state.revision = 0;
    this.seats = new Map();
    this.catTarget = { x: CAT_ITEM.x, z: CAT_ITEM.z };
    this.catMoving = true;
    this.loaded = false;
    this.loadPersisted();
    this.onMessage('whoami', (client) => {
      const p = this.state.players.get(client.sessionId);
      if (!p) return;
      client.send('seat', { seat: p.seat, key: this.seats.get(p.seat), roomId: this.roomId });
    });
    this.onMessage('move', (client, message) => this.handleMove(client, message));
    this.onMessage('interact', (client) => this.handleInteract(client));
    this.onMessage('emote', (client, message) => this.handleEmote(client, message));
    this.setSimulationInterval((dt) => this.tick(dt), 100);
    console.log('[room created]', this.roomId, 'autoDispose=', this.autoDispose);
  }

  persistPath() {
    return path.join(DATA_DIR, `${this.roomId}.json`);
  }

  loadPersisted() {
    try {
      if (!fs.existsSync(this.persistPath())) return;
      const saved = JSON.parse(fs.readFileSync(this.persistPath(), 'utf8'));
      this.state.sharedDone = !!saved.sharedDone;
      this.state.sharedA = !!saved.sharedA;
      this.state.sharedB = !!saved.sharedB;
      this.state.doorOpen = !!saved.doorOpen;
      this.state.revision = saved.revision || 0;
      if (this.state.doorOpen) {
        this.state.catState = 'wait_beach';
        this.state.catX = CAT_BEACH.x;
        this.state.catZ = CAT_BEACH.z;
        this.catTarget = { ...CAT_BEACH };
        this.catMoving = false;
      } else if (this.state.sharedDone) {
        this.state.catState = 'guide_door';
        this.catTarget = { ...CAT_DOOR };
        this.state.catX = CAT_DOOR.x;
        this.state.catZ = CAT_DOOR.z;
        this.catMoving = false;
      }
      this.loaded = true;
    } catch (e) {
      console.warn('loadPersisted failed', e.message);
    }
  }

  persist() {
    try {
      this.state.revision += 1;
      fs.writeFileSync(this.persistPath(), JSON.stringify({
        roomId: this.roomId,
        sharedA: this.state.sharedA,
        sharedB: this.state.sharedB,
        sharedDone: this.state.sharedDone,
        doorOpen: this.state.doorOpen,
        revision: this.state.revision,
        savedAt: new Date().toISOString(),
      }, null, 2));
    } catch (e) {
      console.warn('persist failed', e.message);
    }
  }

  seatToken(seat) {
    let token = this.seats.get(seat);
    if (!token) {
      token = randomBytes(18).toString('hex');
      this.seats.set(seat, token);
    }
    return token;
  }

  assignSeat(key) {
    for (const [seat, token] of this.seats.entries()) {
      if (token === key) return seat;
    }
    for (let seat = 0; seat < 2; seat++) {
      if (!this.seats.has(seat)) return seat;
    }
    return -1;
  }

  onJoin(client, options = {}) {
    const key = typeof options.key === 'string' ? options.key : '';
    let seat = this.assignSeat(key);
    if (seat < 0) {
      // A seat whose player is offline may be reclaimed when no key was supplied.
      const occupied = new Set([...this.state.players.values()].filter(p => p.online).map(p => p.seat));
      for (let s = 0; s < 2; s++) {
        if (!occupied.has(s) && !key) { seat = s; break; }
      }
    }
    if (seat < 0) {
      client.leave(4000, 'room full');
      return;
    }
    const token = this.seatToken(seat);
    const name = String(options.name || (seat === 0 ? '旅人' : '她')).slice(0, 12) || '玩家';
    const p = new Player();
    p.name = name;
    p.seat = seat;
    p.online = true;
    p.x = seat === 0 ? -1.6 : 1.6;
    p.z = -0.8;
    p.r = seat === 0 ? 0 : Math.PI;
    this.state.players.set(client.sessionId, p);
    client.userData = { seat, key: token };
    this.state.message = `${name} 进入了房间`;
    this.unlock();
    console.log('[join]', this.roomId, client.sessionId, 'seat', seat, 'name', name);
  }

  onLeave(client, code) {
    const p = this.state.players.get(client.sessionId);
    if (p) {
      this.state.players.delete(client.sessionId);
      this.state.message = `${p.name} 暂时离开了`;
    }
    console.log('[leave]', this.roomId, client.sessionId, code);
  }

  handleMove(client, message) {
    if (!message || typeof message.x !== 'number' || typeof message.z !== 'number') return;
    const p = this.state.players.get(client.sessionId);
    if (!p) return;
    const x = Number(message.x);
    const z = Number(message.z);
    const r = Number(message.r);
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    p.x = Math.max(-5.5, Math.min(5.5, x));
    p.z = Math.max(-12, Math.min(4.2, z));
    if (Number.isFinite(r)) p.r = r;
  }

  handleInteract(client) {
    const p = this.state.players.get(client.sessionId);
    if (!p) return;
    if (this.state.sharedDone) {
      client.send('notice', { text: '回忆盒子已经打开了' });
      return;
    }
    if (dist(p.x, p.z, BOX.x, BOX.z) > BOX.r) {
      client.send('notice', { text: '走近桌上的回忆盒子再按 E' });
      return;
    }
    if (p.seat === 0 && !this.state.sharedA) this.state.sharedA = true;
    if (p.seat === 1 && !this.state.sharedB) this.state.sharedB = true;
    if (this.state.sharedA && this.state.sharedB) {
      this.state.sharedDone = true;
      this.state.catState = 'guide_door';
      this.catTarget = { ...CAT_DOOR };
      this.catMoving = true;
      this.state.message = '回忆盒子打开了！猫正带你们去门口';
      this.persist();
    } else {
      this.state.message = p.seat === 0 ? '旅人已按住回忆盒子，等她一起' : '她已按住回忆盒子，等旅人一起';
    }
  }

  handleEmote(client, message) {
    const p = this.state.players.get(client.sessionId);
    if (!p) return;
    const kind = String(message?.kind || 'wave').slice(0, 12);
    this.broadcast('emote', { seat: p.seat, kind }, { except: client });
  }

  tick() {
    if (this.catMoving) {
      const speed = 0.11; // units per 100ms tick
      const dx = this.catTarget.x - this.state.catX;
      const dz = this.catTarget.z - this.state.catZ;
      const d = Math.hypot(dx, dz);
      if (d <= speed) {
        this.state.catX = this.catTarget.x;
        this.state.catZ = this.catTarget.z;
        this.catMoving = false;
        if (this.state.catState === 'guide') this.state.catState = 'wait_item';
        else if (this.state.catState === 'guide_door') this.state.catState = 'wait_door';
        else if (this.state.catState === 'to_beach') this.state.catState = 'wait_beach';
        this.state.message = this.state.catState === 'wait_door' ? '到门口来，两个人一起站到门边' : this.state.message;
      } else {
        this.state.catX += dx / d * speed;
        this.state.catZ += dz / d * speed;
        this.state.catR = Math.atan2(dx, dz);
      }
    }

    // server-authoritative door unlock: both players by the door after shared item
    if (!this.state.doorOpen && this.state.sharedDone) {
      const nearDoor = [...this.state.players.values()].filter(p => dist(p.x, p.z, DOOR.x, DOOR.z) <= DOOR.r);
      const seats = new Set(nearDoor.map(p => p.seat));
      if (seats.has(0) && seats.has(1) && this.state.catState === 'wait_door') {
        this.state.doorOpen = true;
        this.state.catState = 'to_beach';
        this.catTarget = { ...CAT_BEACH };
        this.catMoving = true;
        this.state.message = '门打开了，跟着猫去海边';
        this.persist();
      }
    }

    // Once both are on the beach, cat settles between them.
    if (this.state.doorOpen) {
      const players = [...this.state.players.values()].filter(p => p.online);
      const bothOut = players.length === 2 && players.every(p => p.z < -5.0);
      if (bothOut) {
        const midX = (players[0].x + players[1].x) / 2;
        const midZ = (players[0].z + players[1].z) / 2 + 0.6;
        if (this.state.catState !== 'beach') {
          this.state.catState = 'beach';
          this.state.message = '猫趴在你们中间，一起看海吧';
        }
        this.state.catX += (midX - this.state.catX) * 0.08;
        this.state.catZ += (midZ - this.state.catZ) * 0.08;
      } else if (this.state.catState === 'wait_beach') {
        // wait at beach until both players arrive
      }
    }
  }
}

const server = new Server({
  transport: new WebSocketTransport({ server: http.createServer() }),
  express: (expressApp) => {
    expressApp.use(compression());
    expressApp.use(express.static(path.join(__dirname, 'public')));
    expressApp.get('/api/health', (req, res) => res.json({ ok: true, room: ROOM }));
  },
});
server.define(ROOM, CrossyearRoom);
await server.listen(PORT, '0.0.0.0');
console.log(`PoC server listening on http://127.0.0.1:${PORT}`);
