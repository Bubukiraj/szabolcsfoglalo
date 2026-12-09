const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  }
});

const PORT = process.env.PORT || 3000;


app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, HEAD, OPTIONS');
  res.header('Access-Control-Allow-Headers', '*');
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }
  next();
});

app.use(express.static(path.join(__dirname)));

app.get('/health', (req, res) => {
  res.status(200).json({ status: 'OK', uptime: process.uptime(), rooms: rooms.size });
});

app.get('/ping', (req, res) => {
  res.status(200).send('pong');
});

app.head('/health', (req, res) => res.status(200).end());
app.head('/ping', (req, res) => res.status(200).end());
app.head('/', (req, res) => res.status(200).end());



const rooms = new Map();

const HISTORICAL_BOTS = [
  { name: 'Mc Isti', color: 'p2', colorHex: '#2ecc71' },
  { name: 'Subi Roli', color: 'p3', colorHex: '#3498db' },
  { name: 'QA Ninja', color: 'p4', colorHex: '#f39c12' },
  { name: 'Bug Hunter', color: 'p5', colorHex: '#9b59b6' }
];

function generateRoomCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const numbers = '23456789';
  let code = '';
  for (let i = 0; i < 3; i++) {
    code += letters.charAt(Math.floor(Math.random() * letters.length));
  }
  for (let i = 0; i < 3; i++) {
    code += numbers.charAt(Math.floor(Math.random() * numbers.length));
  }
  return code;
}

function getPlayerSlot(existingPlayers) {
  const taken = existingPlayers.map(p => p.id);
  for (const id of ['p1', 'p2', 'p3', 'p4', 'p5']) {
    if (!taken.includes(id)) return id;
  }
  return null;
}

function getSlotColor(slotId) {
  if (slotId === 'p1') return { color: 'p1', colorHex: '#e74c3c' };
  if (slotId === 'p2') return { color: 'p2', colorHex: '#2ecc71' };
  if (slotId === 'p3') return { color: 'p3', colorHex: '#3498db' };
  if (slotId === 'p4') return { color: 'p4', colorHex: '#f39c12' };
  return { color: 'p5', colorHex: '#9b59b6' };
}

function getNextBotTemplate(existingPlayers) {
  const usedNames = new Set(existingPlayers.map(p => p.name));
  return HISTORICAL_BOTS.find(b => !usedNames.has(b.name)) || HISTORICAL_BOTS[existingPlayers.length % HISTORICAL_BOTS.length];
}

io.on('connection', (socket) => {
  console.log(`[Socket] New connection: ${socket.id}`);

  socket.on('create_room', (data) => {
    const playerName = (data && data.playerName && data.playerName.trim()) || 'Player 1';
    let roomCode = generateRoomCode();
    while (rooms.has(roomCode)) {
      roomCode = generateRoomCode();
    }

    const hostPlayer = {
      socketId: socket.id,
      id: 'p1',
      name: playerName,
      color: 'p1',
      colorHex: '#e74c3c',
      isHost: true,
      isBot: false,
      isReady: true
    };

    const room = {
      code: roomCode,
      hostSocketId: socket.id,
      players: [hostPlayer],
      started: false,
      createdAt: Date.now()
    };

    rooms.set(roomCode, room);
    socket.join(roomCode);
    socket.roomCode = roomCode;
    socket.playerId = 'p1';

    console.log(`[Room Created] Code: ${roomCode}, Host: ${playerName} (${socket.id})`);

    socket.emit('room_created', {
      roomCode: roomCode,
      players: room.players,
      myPlayerId: 'p1'
    });
  });


  socket.on('join_room', (data) => {
    const rawCode = (data && data.roomCode) || '';
    const roomCode = rawCode.trim().toUpperCase();
    const playerName = (data && data.playerName && data.playerName.trim()) || 'Commander';

    const room = rooms.get(roomCode);
    if (!room) {
      return socket.emit('room_error', { message: `Room "${roomCode}" does not exist! Please check the code.` });
    }

    if (room.started) {
      return socket.emit('room_error', { message: 'The match in this room has already started!' });
    }

    const humanCount = room.players.filter(p => !p.isBot).length;
    if (humanCount >= 5) {
      return socket.emit('room_error', { message: 'This room is full (all 5 players have joined)!' });
    }

    const slotId = getPlayerSlot(room.players);
    if (!slotId) {
      return socket.emit('room_error', { message: 'No open player slots in this room!' });
    }

    const colors = getSlotColor(slotId);
    const newPlayer = {
      socketId: socket.id,
      id: slotId,
      name: playerName,
      color: colors.color,
      colorHex: colors.colorHex,
      isHost: false,
      isBot: false,
      isReady: true
    };

    room.players.push(newPlayer);
    socket.join(roomCode);
    socket.roomCode = roomCode;
    socket.playerId = slotId;

    console.log(`[Room Joined] Code: ${roomCode}, Player: ${playerName} (${slotId})`);

    socket.emit('room_joined', {
      roomCode: roomCode,
      players: room.players,
      myPlayerId: slotId
    });


    io.to(roomCode).emit('room_update', {
      players: room.players,
      hostSocketId: room.hostSocketId
    });
  });


  socket.on('fill_bot_slot', (data) => {
    const room = rooms.get(socket.roomCode);
    if (!room || room.hostSocketId !== socket.id || room.started) return;

    if (room.players.length >= 5) return;

    const slotId = getPlayerSlot(room.players);
    if (!slotId) return;

    const colors = getSlotColor(slotId);
    const botTemplate = getNextBotTemplate(room.players);

    const botPlayer = {
      socketId: null,
      id: slotId,
      name: botTemplate.name,
      color: colors.color,
      colorHex: colors.colorHex,
      isHost: false,
      isBot: true,
      isReady: true
    };

    room.players.push(botPlayer);
    io.to(room.code).emit('room_update', {
      players: room.players,
      hostSocketId: room.hostSocketId
    });
  });


  socket.on('start_game', () => {
    const room = rooms.get(socket.roomCode);
    if (!room || room.hostSocketId !== socket.id) return;
    if (room.started) return;


    while (room.players.length < 5) {
      const slotId = getPlayerSlot(room.players);
      const colors = getSlotColor(slotId);
      const botTemplate = getNextBotTemplate(room.players);
      room.players.push({
        socketId: null,
        id: slotId,
        name: botTemplate.name,
        color: colors.color,
        colorHex: colors.colorHex,
        isHost: false,
        isBot: true,
        isReady: true
      });
    }

    room.started = true;
    console.log(`[Game Started] Room: ${room.code}, Players:`, room.players.map(p => `${p.name} (${p.id})`));


    io.to(room.code).emit('game_started', {
      players: room.players
    });
  });



  socket.on('game_action', (actionData) => {
    const roomCode = socket.roomCode;
    if (!roomCode || !rooms.has(roomCode)) return;


    socket.to(roomCode).emit('remote_game_action', actionData);
  });


  socket.on('disconnect', () => {
    console.log(`[Socket] Disconnected: ${socket.id}`);
    const roomCode = socket.roomCode;
    if (!roomCode || !rooms.has(roomCode)) return;

    const room = rooms.get(roomCode);

    if (!room.started) {

      room.players = room.players.filter(p => p.socketId !== socket.id);

      if (room.players.length === 0) {
        rooms.delete(roomCode);
        console.log(`[Room Deleted] Empty room deleted: ${roomCode}`);
      } else {

        if (room.hostSocketId === socket.id) {
          const nextHost = room.players.find(p => !p.isBot);
          if (nextHost) {
            nextHost.isHost = true;
            room.hostSocketId = nextHost.socketId;
          }
        }
        io.to(roomCode).emit('room_update', {
          players: room.players,
          hostSocketId: room.hostSocketId
        });
      }
    } else {

      const leftPlayer = room.players.find(p => p.socketId === socket.id);
      if (leftPlayer) {
        leftPlayer.isBot = true;
        leftPlayer.socketId = null;
        console.log(`[Player Left] ${leftPlayer.name} (${leftPlayer.id}) left the game, replaced by a bot.`);

        let newHostPlayerId = null;
        if (room.hostSocketId === socket.id || leftPlayer.isHost) {
          const nextHost = room.players.find(p => !p.isBot && p.socketId);
          if (nextHost) {
            nextHost.isHost = true;
            room.hostSocketId = nextHost.socketId;
            newHostPlayerId = nextHost.id;
            console.log(`[New Host] ${nextHost.name} (${nextHost.id}) is now the host in room ${roomCode}!`);
          } else {
            console.log(`[Room Closed] All human players left room: ${roomCode}`);
            rooms.delete(roomCode);
            return;
          }
        }

        io.to(roomCode).emit('player_disconnected', {
          playerId: leftPlayer.id,
          playerName: leftPlayer.name,
          newHostPlayerId: newHostPlayerId
        });
      }
    }
  });
});

server.listen(PORT, () => {
  console.log(`🏰 USA Conquest server running at http://localhost:${PORT}!`);
  console.log(`🌐 Ready on Render.com to host 5-player multiplayer rooms.`);
});
