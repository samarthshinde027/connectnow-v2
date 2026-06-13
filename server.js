const express=require('express'),http=require('http'),path=require('path');
const {Server}=require('socket.io');
const app=express(),server=http.createServer(app),io=new Server(server,{cors:{origin:'*'}});
const PORT=process.env.PORT||3000;
app.use(express.static(path.join(__dirname,'public')));
app.get('*',(req,res)=>res.sendFile(path.join(__dirname,'public','index.html')));
const rooms=new Map();
const users=r=>rooms.has(r)?Array.from(rooms.get(r).users.values()):[];
function ensure(r,p='',h=''){if(!rooms.has(r))rooms.set(r,{password:p||'',hostId:h,users:new Map(),notes:'',board:[],poll:null,game:null});return rooms.get(r)}
io.on('connection',s=>{
 s.on('join-room',({roomId,user,password})=>{
  const existed=rooms.has(roomId),room=ensure(roomId,password,s.id);
  if(existed&&room.password&&room.password!==password){s.emit('wrong-password');return}
  const u={id:s.id,name:user?.name||'Guest',email:user?.email||'',avatar:user?.avatar||'GU',isHost:s.id===room.hostId,hand:false};
  s.join(roomId);s.data.roomId=roomId;s.data.user=u;room.users.set(s.id,u);
  s.emit('room-ready',{existingUsers:users(roomId).filter(x=>x.id!==s.id),room:{notes:room.notes,board:room.board,poll:room.poll,game:room.game}});
  s.to(roomId).emit('user-joined',u);io.to(roomId).emit('participants-update',users(roomId));
 });
 s.on('offer',d=>io.to(d.targetId).emit('offer',{fromId:s.id,offer:d.offer,user:s.data.user}));
 s.on('answer',d=>io.to(d.targetId).emit('answer',{fromId:s.id,answer:d.answer}));
 s.on('ice-candidate',d=>io.to(d.targetId).emit('ice-candidate',{fromId:s.id,candidate:d.candidate}));
 s.on('chat-message',d=>io.to(d.roomId).emit('chat-message',{name:s.data.user?.name||'Guest',message:d.message,time:new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}));
 s.on('system-file',d=>io.to(d.roomId).emit('system-message',`${s.data.user?.name||'Someone'} shared file: ${d.fileName}`));
 s.on('reaction',d=>io.to(d.roomId).emit('reaction',{from:s.data.user?.name||'Guest',reaction:d.reaction}));
 s.on('raise-hand',d=>{let r=rooms.get(d.roomId),u=r?.users.get(s.id);if(!u)return;u.hand=d.raised;io.to(d.roomId).emit('participants-update',users(d.roomId));io.to(d.roomId).emit('system-message',`${u.name} ${d.raised?'raised hand ✋':'lowered hand'}`)});
 s.on('notes-update',d=>{let r=rooms.get(d.roomId);if(!r)return;r.notes=d.notes;s.to(d.roomId).emit('notes-update',d.notes)});
 s.on('whiteboard-draw',d=>{let r=rooms.get(d.roomId);if(!r)return;r.board.push(d.line);s.to(d.roomId).emit('whiteboard-draw',d.line)});
 s.on('whiteboard-clear',d=>{let r=rooms.get(d.roomId);if(!r)return;r.board=[];io.to(d.roomId).emit('whiteboard-clear')});
 s.on('poll-create',d=>{let r=rooms.get(d.roomId);if(!r)return;r.poll={question:d.question,options:d.options.map(o=>({text:o,votes:0})),voters:{}};io.to(d.roomId).emit('poll-update',r.poll)});
 s.on('poll-vote',d=>{let r=rooms.get(d.roomId);if(!r?.poll||r.poll.voters[s.id]!=null)return;if(r.poll.options[d.index]){r.poll.options[d.index].votes++;r.poll.voters[s.id]=d.index;io.to(d.roomId).emit('poll-update',r.poll)}});
 s.on('game-start',d=>{let r=rooms.get(d.roomId);if(!r)return;r.game=d.type==='ttt'?{type:'ttt',state:{board:Array(9).fill(''),turn:'X',winner:''}}:{type:'rps',state:{choices:{},result:''}};io.to(d.roomId).emit('game-update',r.game)});
 s.on('ttt-move',d=>{let r=rooms.get(d.roomId),g=r?.game;if(!g||g.type!=='ttt')return;let st=g.state;if(st.board[d.index]||st.winner)return;st.board[d.index]=st.turn;[[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]].forEach(w=>{if(st.board[w[0]]&&st.board[w[0]]===st.board[w[1]]&&st.board[w[1]]===st.board[w[2]])st.winner=st.board[w[0]]});if(!st.winner&&st.board.every(Boolean))st.winner='Draw';st.turn=st.turn==='X'?'O':'X';io.to(d.roomId).emit('game-update',g)});
 s.on('rps-choice',d=>{let r=rooms.get(d.roomId),g=r?.game;if(!g||g.type!=='rps')return;g.state.choices[s.id]={name:s.data.user?.name||'Guest',choice:d.choice};let a=Object.values(g.state.choices);if(a.length>=2){let x=a[0],y=a[1],res='Draw';if((x.choice==='Rock'&&y.choice==='Scissors')||(x.choice==='Paper'&&y.choice==='Rock')||(x.choice==='Scissors'&&y.choice==='Paper'))res=x.name+' wins';else if(x.choice!==y.choice)res=y.name+' wins';g.state.result=`${x.name}: ${x.choice} | ${y.name}: ${y.choice} → ${res}`}io.to(d.roomId).emit('game-update',g)});
 s.on('host-mute-user',d=>{let r=rooms.get(s.data.roomId);if(r?.hostId===s.id)io.to(d.targetId).emit('muted-by-host')});
 s.on('host-remove-user',d=>{let r=rooms.get(s.data.roomId);if(r?.hostId===s.id)io.to(d.targetId).emit('removed-by-host')});
 s.on('disconnect',()=>{let r=rooms.get(s.data.roomId);if(!r)return;r.users.delete(s.id);s.to(s.data.roomId).emit('user-left',s.id);if(r.hostId===s.id){let n=r.users.keys().next().value;if(n){r.hostId=n;let u=r.users.get(n);if(u)u.isHost=true}}io.to(s.data.roomId).emit('participants-update',users(s.data.roomId));if(!r.users.size)rooms.delete(s.data.roomId)});
});
server.listen(PORT,()=>console.log('ConnectNow SuperApp running on '+PORT));