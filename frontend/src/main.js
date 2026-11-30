import { createApp } from 'vue';
import { createRouter, createWebHashHistory } from 'vue-router';
import AdminApp from './AdminApp.vue';
import InvitationApp from './InvitationApp.vue';
import './style.css';

if (location.pathname === '/admin' || location.pathname === '/admin/') {
  const router = createRouter({
    history: createWebHashHistory(),
    routes: [
      { path: '/', name: 'dashboard' },
      { path: '/usuarios', name: 'users' },
      { path: '/usuarios/novo', name: 'user-new' },
      { path: '/usuarios/:id/editar', name: 'user-edit' },
      { path: '/convidados', name: 'guests' },
    ],
  });
  createApp(AdminApp).use(router).mount('#app');
} else {
  createApp(InvitationApp).mount('#app');
}
