<script setup>
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from './api';
import ModalDialog from './ModalDialog.vue';
import PasswordInput from './PasswordInput.vue';

const route = useRoute();
const router = useRouter();
const user = ref(null);
const booting = ref(true);
const loading = ref(false);
const saving = ref(false);
const login = ref({ username: '', password: '' });
const loginError = ref('');
const pageError = ref('');
const toastMessage = ref('');
const toastError = ref(false);
const drawerOpen = ref(false);
const menuButton = ref(null);
const closeMenuButton = ref(null);
const dashboard = ref({ users: 0, guests: 0, confirmed: 0, declined: 0, pending: 0 });
const users = ref({ items: [], page: 1, totalPages: 1 });
const relationships = ref([]);
const guests = ref([]);
const presenceFilter = ref('all');
const filteredGuests = computed(() => guests.value.filter((guest) => {
  if (presenceFilter.value === 'all') return true;
  if (presenceFilter.value === 'pending') return !guest.presence_responded;
  if (presenceFilter.value === 'confirmed') return guest.presence_responded && guest.confirmed_presence;
  return guest.presence_responded && !guest.confirmed_presence;
}));
const userForm = ref({});
const userErrors = ref({});
const guestRows = ref([]);
const guestErrors = ref({});
const guestForm = ref(null);
const guestMode = ref('edit');
const formAlert = ref('');
const modalAlert = ref('');
const confirmation = ref(null);
const userDirty = ref(false);
const batchDirty = ref(false);
const guestDirty = ref(false);
const hasChanges = computed(() => userDirty.value || batchDirty.value || guestDirty.value);
const isUserEdit = computed(() => route.name === 'user-edit');
const inviteLink = ref(null);
const inviteError = ref('');
const inviteLoading = ref(false);
let toastTimer;
let requestId = 0;
let inviteRequestId = 0;

const blankUser = () => ({ nome: '', username: '', email: '', phone: '', password: '', confirmPassword: '', currentPassword: '', is_active: true });
const blankGuest = () => ({ name: '', social_name: '', relationship: '', phone: '' });

function presenceStatus(guest) {
  if (!guest.presence_responded) return { label: 'Pendente', className: 'pending' };
  return guest.confirmed_presence
    ? { label: 'Confirmado', className: 'confirmed' }
    : { label: 'Não confirmado', className: 'declined' };
}

function toast(message, error = false) {
  toastMessage.value = message;
  toastError.value = error;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastMessage.value = ''; }, 3000);
}

function ask(title, message, confirmText = 'Confirmar') {
  return new Promise((resolve) => {
    confirmation.value = { title, message, confirmText, resolve };
  });
}

function answer(value) {
  const pending = confirmation.value;
  confirmation.value = null;
  pending?.resolve(value);
}

async function discardChanges() {
  if (!hasChanges.value) return true;
  const accepted = await ask('Alterações não salvas', 'Se sair agora, suas alterações serão perdidas.', 'Sair sem salvar');
  if (accepted) {
    userDirty.value = false;
    batchDirty.value = false;
    guestDirty.value = false;
    guestForm.value = null;
  }
  return accepted;
}

const removeGuard = router.beforeEach(async () => discardChanges());

function beforeUnload(event) {
  if (hasChanges.value) {
    event.preventDefault();
    event.returnValue = '';
  }
}

function onKeydown(event) {
  if (event.key === 'Escape' && !confirmation.value && !guestForm.value) drawerOpen.value = false;
}

function handleError(err) {
  if (err.status === 401) {
    user.value = null;
    loginError.value = 'Sua sessão expirou. Faça login novamente.';
  } else {
    toast(err.message, true);
  }
}

async function loadPage() {
  if (!user.value) return;
  const id = ++requestId;
  loading.value = true;
  pageError.value = '';
  formAlert.value = '';
  drawerOpen.value = false;
  try {
    if (route.name === 'dashboard') {
      const [userData, guestData] = await Promise.all([api('/users?page=1'), api('/guests')]);
      if (id !== requestId) return;
      dashboard.value = {
        users: userData.total,
        guests: guestData.items.length,
        confirmed: guestData.items.filter((guest) => guest.presence_responded && guest.confirmed_presence).length,
        declined: guestData.items.filter((guest) => guest.presence_responded && !guest.confirmed_presence).length,
        pending: guestData.items.filter((guest) => !guest.presence_responded).length,
      };
    } else if (route.name === 'users') {
      const data = await api(`/users?page=${encodeURIComponent(route.query.page || 1)}`);
      if (id !== requestId) return;
      users.value = data;
    } else if (route.name === 'user-new' || route.name === 'user-edit') {
      const found = isUserEdit.value ? await api(`/users/${encodeURIComponent(route.params.id)}`) : null;
      if (id !== requestId) return;
      userForm.value = { ...blankUser(), ...found };
      userErrors.value = {};
      userDirty.value = false;
    } else if (route.name === 'guests') {
      const [relations, guestData] = await Promise.all([api('/relationships'), api('/guests')]);
      if (id !== requestId) return;
      relationships.value = relations.items;
      guests.value = guestData.items;
      guestRows.value = [blankGuest()];
      guestErrors.value = {};
      batchDirty.value = false;
      guestDirty.value = false;
      guestForm.value = null;
    }
  } catch (err) {
    if (id !== requestId) return;
    if (err.status === 401) handleError(err);
    else pageError.value = err.message;
  } finally {
    if (id === requestId) loading.value = false;
  }
}

watch(() => route.fullPath, loadPage);
watch(drawerOpen, async (open) => {
  await nextTick();
  if (drawerOpen.value !== open) return;
  if (open) closeMenuButton.value?.focus();
  else menuButton.value?.focus();
});

async function submitLogin() {
  saving.value = true;
  loginError.value = '';
  try {
    const data = await api('/auth/login', { method: 'POST', body: login.value });
    user.value = data.user;
    login.value = { username: '', password: '' };
    if (route.name !== 'dashboard') await router.replace('/');
    else await loadPage();
  } catch (err) {
    loginError.value = err.message;
  } finally {
    saving.value = false;
  }
}

async function logout() {
  if (!await discardChanges()) return;
  try {
    await api('/auth/logout', { method: 'POST' });
    user.value = null;
    drawerOpen.value = false;
    loginError.value = '';
    await router.replace('/');
  } catch (err) {
    handleError(err);
  }
}

function validateUser() {
  const { nome, username, email, password, confirmPassword, currentPassword } = userForm.value;
  const errors = {};
  if (!nome.trim()) errors.nome = 'Nome é obrigatório.';
  if (!username.trim()) errors.username = 'Usuário é obrigatório.';
  if (!email.trim()) errors.email = 'E-mail é obrigatório.';
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) errors.email = 'E-mail inválido.';
  if (!isUserEdit.value || password) {
    if (!password) errors.password = 'Senha é obrigatória.';
    else if (password.length < 10) errors.password = 'A senha deve ter pelo menos 10 caracteres.';
    if (!confirmPassword) errors.confirmPassword = 'Confirmação de senha é obrigatória.';
    else if (password && password !== confirmPassword) errors.confirmPassword = 'As senhas não conferem.';
    if (isUserEdit.value && password && !currentPassword) {
      errors.currentPassword = 'Informe a senha atual do usuário para alterar a senha.';
    }
  }
  return errors;
}

function onUserInput(event) {
  userDirty.value = true;
  const name = event.target.name;
  if (!name) return;
  const currentErrors = validateUser();
  const fields = [name];
  if (name === 'password' && (userErrors.value.confirmPassword || userForm.value.confirmPassword)) {
    fields.push('confirmPassword');
  }
  if (name === 'password' && userErrors.value.currentPassword) fields.push('currentPassword');
  for (const field of fields) {
    if (userErrors.value[field] || field !== name) {
      if (currentErrors[field]) userErrors.value[field] = currentErrors[field];
      else delete userErrors.value[field];
    }
  }
  if (!Object.keys(userErrors.value).length && formAlert.value === 'Revise os campos destacados.') {
    formAlert.value = '';
  }
}

async function saveUser() {
  userErrors.value = validateUser();
  if (Object.keys(userErrors.value).length) {
    formAlert.value = 'Revise os campos destacados.';
    return;
  }
  saving.value = true;
  formAlert.value = '';
  try {
    const url = isUserEdit.value ? `/users/${encodeURIComponent(route.params.id)}` : '/users';
    await api(url, { method: isUserEdit.value ? 'PUT' : 'POST', body: userForm.value });
    userDirty.value = false;
    toast(isUserEdit.value ? 'Usuário atualizado com sucesso.' : 'Usuário cadastrado com sucesso.');
    await router.push('/usuarios');
  } catch (err) {
    if (err.status === 401) handleError(err);
    else {
      userErrors.value = err.data?.fields || {};
      formAlert.value = err.message;
    }
  } finally {
    saving.value = false;
  }
}

async function deleteUser(item) {
  if (!await ask('Excluir usuário?', `O usuário "${item.nome}" será excluído.`, 'Excluir')) return;
  try {
    await api(`/users/${encodeURIComponent(item.id)}`, { method: 'DELETE' });
    toast('Usuário excluído com sucesso.');
    await loadPage();
  } catch (err) {
    handleError(err);
  }
}

async function refreshGuests() {
  const data = await api('/guests');
  guests.value = data.items;
}

async function saveBatch() {
  saving.value = true;
  formAlert.value = '';
  guestErrors.value = {};
  try {
    const data = await api('/guests/batch', { method: 'POST', body: { guests: guestRows.value } });
    guestRows.value = [blankGuest()];
    batchDirty.value = false;
    toast(`${data.items.length} convidado(s) cadastrado(s) com sucesso.`);
    await refreshGuests();
  } catch (err) {
    if (err.status === 401) handleError(err);
    else {
      for (const item of err.data?.errors || []) guestErrors.value[item.index] = item.fields;
      if (!Object.keys(guestErrors.value).length) formAlert.value = err.message;
    }
  } finally {
    saving.value = false;
  }
}

function openGuest(item, mode) {
  guestMode.value = mode;
  guestDirty.value = false;
  modalAlert.value = '';
  guestErrors.value = {};
  guestForm.value = {
    id: item.id,
    name: item.name,
    social_name: item.social_name || '',
    phone: item.phone || '',
    relationship: item.relationship_id || '',
    confirmed_presence: item.confirmed_presence,
    presence_responded: item.presence_responded,
  };
}

async function closeGuest() {
  if (guestDirty.value && !await ask('Alterações não salvas', 'Deseja fechar sem salvar as alterações do convidado?', 'Fechar sem salvar')) return;
  guestDirty.value = false;
  guestForm.value = null;
}

async function saveGuest() {
  saving.value = true;
  modalAlert.value = '';
  guestErrors.value = {};
  try {
    await api(`/guests/${encodeURIComponent(guestForm.value.id)}`, { method: 'PUT', body: guestForm.value });
    guestDirty.value = false;
    guestForm.value = null;
    toast('Convidado atualizado com sucesso.');
    await refreshGuests();
  } catch (err) {
    if (err.status === 401) handleError(err);
    else {
      guestErrors.value = err.data?.fields || {};
      modalAlert.value = err.message;
    }
  } finally {
    saving.value = false;
  }
}

async function deleteGuest(item) {
  if (!await ask('Excluir convidado?', `O convidado "${item.name}" será excluído.`, 'Excluir')) return;
  try {
    await api(`/guests/${encodeURIComponent(item.id)}`, { method: 'DELETE' });
    toast('Convidado excluído com sucesso.');
    await refreshGuests();
  } catch (err) {
    handleError(err);
  }
}

async function setPresence(item, confirmed) {
  const action = confirmed ? 'confirmar a presença de' : 'marcar como não confirmado:';
  if (!await ask(confirmed ? 'Confirmar presença?' : 'Não confirmar?', `Deseja ${action} "${item.name}"? A resposta não poderá ser alterada depois.`, confirmed ? 'Confirmar' : 'Não confirmar')) return;
  try {
    await api(`/guests/${encodeURIComponent(item.id)}/presence`, { method: 'POST', body: { confirmed } });
    toast(confirmed ? 'Presença confirmada.' : 'Convidado marcado como não confirmado.');
    await refreshGuests();
  } catch (err) {
    if (err.status === 401) handleError(err);
    else {
      toast(err.message, true);
      await refreshGuests().catch(() => {});
    }
  }
}

async function openInvite(item) {
  const request = ++inviteRequestId;
  inviteLink.value = { name: item.name, url: '' };
  inviteError.value = '';
  inviteLoading.value = true;
  try {
    const data = await api(`/guests/${encodeURIComponent(item.id)}/invite`);
    if (request === inviteRequestId && inviteLink.value) {
      inviteLink.value.url = new URL(data.path, location.origin).href;
    }
  } catch (err) {
    if (request !== inviteRequestId || !inviteLink.value) return;
    if (err.status === 401) {
      inviteLink.value = null;
      handleError(err);
    } else {
      inviteError.value = err.message;
    }
  } finally {
    if (request === inviteRequestId) inviteLoading.value = false;
  }
}

async function copyLink() {
  try {
    await navigator.clipboard.writeText(inviteLink.value.url);
    toast('Link copiado.');
  } catch (err) {
    toast('Não foi possível copiar. Selecione e copie o link exibido.', true);
  }
}

onMounted(async () => {
  window.addEventListener('beforeunload', beforeUnload);
  window.addEventListener('keydown', onKeydown);
  try {
    const data = await api('/auth/me');
    user.value = data.user;
    await loadPage();
  } catch (err) {
    if (err.status !== 401) loginError.value = err.message;
  } finally {
    booting.value = false;
  }
});

onBeforeUnmount(() => {
  removeGuard();
  window.removeEventListener('beforeunload', beforeUnload);
  window.removeEventListener('keydown', onKeydown);
  clearTimeout(toastTimer);
});
</script>

<template>
  <div v-if="booting" class="boot-screen">Carregando...</div>
  <main v-else-if="!user" class="login-page">
    <div class="login-art">
      <span class="wordmark light-logo">entre<span>laços</span><i>.</i></span>
      <div>
        <p class="eyebrow light">UM LUGAR PARA ORGANIZAR O AMOR</p>
        <h1>Cada detalhe<br><em>importa.</em></h1>
        <p>Cuide da sua lista de convidados e acompanhe cada confirmação em um só lugar.</p>
      </div>
      <span class="login-art-bottom">FEITO PARA CELEBRAR HISTÓRIAS ✦</span>
    </div>
    <div class="login-side">
      <form class="login-form" @submit.prevent="submitLogin">
        <p class="eyebrow">ÁREA DOS ANFITRIÕES</p>
        <h2>Bem-vindo<br><em>de volta.</em></h2>
        <p class="subtle">Entre para cuidar dos preparativos do seu grande dia.</p>
        <p v-if="loginError" class="alert error" role="alert">{{ loginError }}</p>
        <label for="login-user">Usuário</label>
        <input id="login-user" v-model="login.username" autocomplete="username" required placeholder="Seu nome de usuário">
        <label for="login-password">Senha</label>
        <PasswordInput id="login-password" v-model="login.password" autocomplete="current-password" required placeholder="Sua senha" />
        <button class="button primary wide" type="submit" :disabled="saving">Entrar <span>↗</span></button>
        <a class="back-link" href="/">← Voltar para o convite</a>
      </form>
    </div>
  </main>
  <div v-else class="admin-shell">
    <div v-if="drawerOpen" class="drawer-backdrop" @click="drawerOpen = false"></div>
    <aside id="admin-menu" class="sidebar" :class="{ open: drawerOpen }" :inert="!drawerOpen">
      <div class="sidebar-top">
        <span class="wordmark">entre<span>laços</span><i>.</i></span>
        <button ref="closeMenuButton" class="close-menu" type="button" aria-label="Fechar menu" @click="drawerOpen = false">×</button>
      </div>
      <p class="sidebar-caption">PAINEL DO CASAMENTO</p>
      <p class="nav-caption">GERENCIAR</p>
      <nav class="side-nav" aria-label="Menu principal">
        <RouterLink to="/" @click="drawerOpen = false"><span>◫</span> Visão geral <span class="nav-arrow">↗</span></RouterLink>
        <RouterLink to="/convidados" @click="drawerOpen = false"><span>♧</span> Convidados <span class="nav-arrow">↗</span></RouterLink>
        <RouterLink to="/usuarios" @click="drawerOpen = false"><span>◉</span> Usuários <span class="nav-arrow">↗</span></RouterLink>
      </nav>
      <div class="sidebar-account"><span class="avatar">{{ user.nome.charAt(0).toUpperCase() }}</span><div><strong>{{ user.nome }}</strong><small>Administrador</small></div></div>
      <button class="button quiet mobile-logout" type="button" @click="logout">Sair do painel ↗</button>
    </aside>

    <div class="admin-main">
      <header class="admin-header">
        <button ref="menuButton" class="menu-button" type="button" :aria-expanded="drawerOpen" aria-controls="admin-menu" :aria-label="drawerOpen ? 'Fechar menu' : 'Abrir menu'" @click="drawerOpen = !drawerOpen"><span></span><span></span><span></span></button>
        <div><span class="header-breadcrumb">PAINEL / </span><strong>{{ route.name === 'guests' ? 'Convidados' : String(route.name).startsWith('user') ? 'Usuários' : 'Visão geral' }}</strong></div>
        <button class="button quiet desktop-logout" type="button" @click="logout">Sair <span>↗</span></button>
      </header>

      <main class="admin-content">
        <p v-if="loading" class="subtle" role="status">Carregando...</p>
        <div v-else-if="pageError" class="alert error" role="alert">{{ pageError }}</div>
        <template v-else-if="route.name === 'dashboard'">
          <div class="page-heading">
            <div><h1>Olá, {{ user.nome }}<em>.</em></h1><p class="subtle">Tudo o que importa para celebrar, em um só lugar.</p></div>
            <span class="heading-mark" aria-hidden="true">✳</span>
          </div>
          <div class="stat-grid">
            <RouterLink class="stat-card" to="/convidados"><span class="stat-icon">♧</span><span class="stat-label">CONVIDADOS</span><strong>{{ dashboard.guests }}</strong><small>pessoas na sua lista <span>↗</span></small></RouterLink>
            <RouterLink class="stat-card" to="/convidados"><span class="stat-icon sage">✓</span><span class="stat-label">PRESENÇAS CONFIRMADAS</span><strong>{{ dashboard.confirmed }}</strong><small>prontas para celebrar <span>↗</span></small></RouterLink>
            <RouterLink class="stat-card" to="/convidados"><span class="stat-icon">×</span><span class="stat-label">NÃO CONFIRMADOS</span><strong>{{ dashboard.declined }}</strong><small>respostas negativas <span>↗</span></small></RouterLink>
            <RouterLink class="stat-card" to="/convidados"><span class="stat-icon">…</span><span class="stat-label">PENDENTES</span><strong>{{ dashboard.pending }}</strong><small>aguardando resposta <span>↗</span></small></RouterLink>
          </div>
          <section class="share-card">
            <div class="share-icon">↗</div><div class="share-copy"><p class="eyebrow">COMPARTILHE ESSE MOMENTO</p><h2>Um convite para cada pessoa.</h2><p class="subtle">Na lista de convidados, abra o link individual e envie-o à pessoa correspondente.</p>
              <RouterLink class="button primary invite-list-link" to="/convidados">Ver convidados</RouterLink>
            </div><span class="share-flower" aria-hidden="true">✺</span>
          </section>
          <div class="dashboard-end"><span>✦</span><p>CADA CONFIRMAÇÃO É MAIS UM MOTIVO PARA SORRIR</p><span>✦</span></div>
        </template>

        <template v-else-if="route.name === 'users'">
          <div class="page-heading compact"><div><p class="eyebrow">QUEM CUIDA DOS DETALHES</p><h1>Usuários<em>.</em></h1><p class="subtle">Gerencie quem tem acesso ao painel.</p></div><RouterLink class="button primary" to="/usuarios/novo">+ Novo usuário</RouterLink></div>
          <section class="panel">
            <div v-if="users.items.length" class="table-wrap"><table><thead><tr><th>Nome</th><th>Usuário</th><th>E-mail</th><th>Status</th><th>Ações</th></tr></thead><tbody><tr v-for="item in users.items" :key="item.id"><td><strong>{{ item.nome }}</strong></td><td>{{ item.username }}</td><td>{{ item.email }}</td><td><span class="badge" :class="item.is_active ? 'confirmed' : 'pending'">{{ item.is_active ? 'Ativo' : 'Inativo' }}</span></td><td><div class="table-actions"><RouterLink :to="`/usuarios/${item.id}/editar`">Editar</RouterLink><button type="button" @click="deleteUser(item)">Excluir</button></div></td></tr></tbody></table></div>
            <p v-else class="empty-state">Nenhum usuário cadastrado.</p>
            <div v-if="users.totalPages > 1" class="pagination"><RouterLink v-if="users.page > 1" :to="{ path: '/usuarios', query: { page: users.page - 1 } }">← Anterior</RouterLink><span>Página {{ users.page }} de {{ users.totalPages }}</span><RouterLink v-if="users.page < users.totalPages" :to="{ path: '/usuarios', query: { page: users.page + 1 } }">Próxima →</RouterLink></div>
          </section>
        </template>

        <template v-else-if="route.name === 'user-new' || route.name === 'user-edit'">
          <div class="page-heading compact"><div><p class="eyebrow">EQUIPE DE ORGANIZAÇÃO</p><h1>{{ isUserEdit ? 'Editar usuário' : 'Novo usuário' }}<em>.</em></h1><p class="subtle">Preencha as informações de acesso ao painel.</p></div><RouterLink class="button outline" to="/usuarios">← Voltar</RouterLink></div>
          <form class="panel form-panel" novalidate @submit.prevent="saveUser" @input="onUserInput" @change="userDirty = true">
            <div class="panel-head"><div><h2>Dados do usuário</h2><p class="subtle">Campos com * são obrigatórios.</p></div></div>
            <p v-if="formAlert" class="alert error" role="alert">{{ formAlert }}</p>
            <div class="form-grid">
              <div class="field"><label for="user-name">Nome *</label><input id="user-name" v-model="userForm.nome" name="nome" required :aria-invalid="!!userErrors.nome" :aria-describedby="userErrors.nome ? 'user-name-error' : undefined"><small v-if="userErrors.nome" id="user-name-error" class="field-error">{{ userErrors.nome }}</small></div>
              <div class="field"><label for="user-username">Usuário *</label><input id="user-username" v-model="userForm.username" name="username" required :aria-invalid="!!userErrors.username" :aria-describedby="userErrors.username ? 'user-username-error' : undefined"><small v-if="userErrors.username" id="user-username-error" class="field-error">{{ userErrors.username }}</small></div>
              <div class="field"><label for="user-email">E-mail *</label><input id="user-email" v-model="userForm.email" name="email" type="email" required :aria-invalid="!!userErrors.email" :aria-describedby="userErrors.email ? 'user-email-error' : undefined"><small v-if="userErrors.email" id="user-email-error" class="field-error">{{ userErrors.email }}</small></div>
              <div class="field"><label for="user-phone">Telefone</label><input id="user-phone" v-model="userForm.phone" type="tel"></div>
              <div class="field"><label for="user-password">{{ isUserEdit ? 'Nova senha' : 'Senha *' }}</label><PasswordInput id="user-password" v-model="userForm.password" name="password" autocomplete="new-password" :required="!isUserEdit" :aria-invalid="!!userErrors.password" :aria-describedby="userErrors.password ? 'user-password-error' : undefined" /><small v-if="userErrors.password" id="user-password-error" class="field-error">{{ userErrors.password }}</small><small v-else class="subtle">Mínimo de 10 caracteres{{ isUserEdit ? '; deixe em branco para manter a senha atual.' : '.' }}</small></div>
              <div class="field"><label for="user-confirm">Confirmar senha{{ isUserEdit ? '' : ' *' }}</label><PasswordInput id="user-confirm" v-model="userForm.confirmPassword" name="confirmPassword" autocomplete="new-password" :required="!isUserEdit" :aria-invalid="!!userErrors.confirmPassword" :aria-describedby="userErrors.confirmPassword ? 'user-confirm-error' : undefined" /><small v-if="userErrors.confirmPassword" id="user-confirm-error" class="field-error">{{ userErrors.confirmPassword }}</small></div>
              <div v-if="isUserEdit" class="field"><label for="user-current">Senha atual do usuário</label><PasswordInput id="user-current" v-model="userForm.currentPassword" name="currentPassword" autocomplete="current-password" :aria-invalid="!!userErrors.currentPassword" :aria-describedby="userErrors.currentPassword ? 'user-current-error' : undefined" /><small v-if="userErrors.currentPassword" id="user-current-error" class="field-error">{{ userErrors.currentPassword }}</small><small v-else class="subtle">Obrigatória para alterar a senha.</small></div>
            </div>
            <label class="checkbox"><input v-model="userForm.is_active" type="checkbox"> Usuário ativo</label>
            <div class="form-actions"><RouterLink class="button quiet" to="/usuarios">Cancelar</RouterLink><button class="button primary" type="submit" :disabled="saving">Salvar usuário ↗</button></div>
          </form>
        </template>

        <template v-else-if="route.name === 'guests'">
          <div class="page-heading compact"><div><p class="eyebrow">AS PESSOAS DO SEU GRANDE DIA</p><h1>Convidados<em>.</em></h1><p class="subtle">Organize sua lista e acompanhe cada presença.</p></div><span class="count-pill">{{ guests.length }} convidados</span></div>
          <section class="panel"><div class="panel-head"><div><h2>Adicionar convidado</h2><p class="subtle">Preencha os dados do convidado e salve.</p></div><span class="section-mark">✦</span></div>
            <p v-if="formAlert" class="alert error" role="alert">{{ formAlert }}</p>
            <div v-for="(row, index) in guestRows" :key="index" class="batch-row" @input="batchDirty = true" @change="batchDirty = true">
              <div class="field"><label :for="`guest-name-${index}`">Nome *</label><input :id="`guest-name-${index}`" v-model="row.name" placeholder="Nome do convidado"><small v-if="guestErrors[index]?.name" class="field-error">{{ guestErrors[index].name }}</small></div>
              <div class="field"><label :for="`guest-social-${index}`">Nome social</label><input :id="`guest-social-${index}`" v-model="row.social_name" placeholder="Opcional"></div>
              <div class="field"><label :for="`guest-relation-${index}`">Relação *</label><select :id="`guest-relation-${index}`" v-model="row.relationship"><option value="">Selecione</option><option v-for="relation in relationships" :key="relation.id" :value="relation.id">{{ relation.name }}</option></select><small v-if="guestErrors[index]?.relationship" class="field-error">{{ guestErrors[index].relationship }}</small></div>
              <div class="field"><label :for="`guest-phone-${index}`">Telefone</label><input :id="`guest-phone-${index}`" v-model="row.phone" type="tel" placeholder="Opcional"></div>
            </div>
            <div class="batch-actions"><button class="button primary" type="button" :disabled="saving" @click="saveBatch">Adicionar convidado ↗</button></div>
          </section>
          <section class="panel"><div class="panel-head"><div><h2>Lista de convidados</h2>          <p class="subtle">Cada convidado tem um link individual de confirmação.</p></div><div class="field presence-filter"><label for="presence-filter">Filtrar presença</label><select id="presence-filter" v-model="presenceFilter"><option value="all">Todos</option><option value="confirmed">Confirmado</option><option value="declined">Não confirmado</option><option value="pending">Pendente</option></select></div></div>
                      <div v-if="guests.length && !filteredGuests.length" class="empty-state">Nenhum convidado com esse status.</div>
                      <div v-else-if="guests.length" class="table-wrap"><table><thead><tr><th>Nome</th><th>Presença</th><th>Nome social</th><th>Relação</th><th>Telefone</th><th>Ações</th></tr></thead><tbody><tr v-for="item in filteredGuests" :key="item.id"><td><strong>{{ item.name }}</strong></td><td><span class="badge" :class="presenceStatus(item).className">{{ presenceStatus(item).label }}</span></td><td>{{ item.social_name || '—' }}</td><td>{{ item.relationship_name || '—' }}</td><td>{{ item.phone || '—' }}</td><td><div class="table-actions"><template v-if="!item.presence_responded"><button type="button" class="action-confirm" @click="setPresence(item, true)">Confirmar</button><button type="button" class="action-decline" @click="setPresence(item, false)">Não confirmar</button></template><button type="button" :disabled="item.presence_responded" :title="item.presence_responded ? 'Link indisponível: o convidado já respondeu' : ''" :aria-label="`Link de ${item.name}`" @click="openInvite(item)">Link</button><button type="button" @click="openGuest(item, 'view')">Ver</button><button type="button" @click="openGuest(item, 'edit')">Editar</button><button type="button" @click="deleteGuest(item)">Excluir</button></div></td></tr></tbody></table></div>
            <p v-else class="empty-state">Nenhum convidado cadastrado ainda.</p>
          </section>
        </template>
      </main>
    </div>

    <ModalDialog v-if="inviteLink" aria-labelledby="invite-link-title" @dismiss="inviteLink = null">
      <p class="eyebrow">CONVITE INDIVIDUAL</p>
      <h2 id="invite-link-title">Link de {{ inviteLink.name }}</h2>
      <p class="subtle">Envie este link apenas para esta pessoa. Quem tiver o link poderá ver e confirmar o convite.</p>
      <p v-if="inviteLoading" class="subtle" role="status">Carregando...</p>
      <p v-if="inviteError" class="alert error" role="alert">{{ inviteError }}</p>
      <div v-if="inviteLink.url" class="field invite-link-field">
        <label for="invite-link">Link do convite</label>
        <input id="invite-link" :value="inviteLink.url" readonly @focus="$event.target.select()">
      </div>
      <div class="modal-actions"><button class="button quiet" type="button" @click="inviteLink = null">Fechar</button><button v-if="inviteLink.url" class="button primary" type="button" @click="copyLink">Copiar link</button></div>
    </ModalDialog>
    <ModalDialog v-if="guestForm" class="guest-modal" aria-labelledby="guest-modal-title" @dismiss="closeGuest">
      <form @submit.prevent="saveGuest" @input="guestDirty = true" @change="guestDirty = true">
        <p class="eyebrow">LISTA DE CONVIDADOS</p><h2 id="guest-modal-title">{{ guestMode === 'view' ? 'Dados do convidado' : 'Editar convidado' }}</h2>
        <p v-if="modalAlert" class="alert error" role="alert">{{ modalAlert }}</p>
        <div class="form-grid">
          <div class="field"><label for="edit-name">Nome *</label><input id="edit-name" v-model="guestForm.name" :disabled="guestMode === 'view'" required><small v-if="guestErrors.name" class="field-error">{{ guestErrors.name }}</small></div>
          <div class="field"><label for="edit-social">Nome social</label><input id="edit-social" v-model="guestForm.social_name" :disabled="guestMode === 'view'"></div>
          <div class="field"><label for="edit-relation">Relação *</label><select id="edit-relation" v-model="guestForm.relationship" :disabled="guestMode === 'view'" required><option value="">Selecione</option><option v-for="relation in relationships" :key="relation.id" :value="relation.id">{{ relation.name }}</option></select><small v-if="guestErrors.relationship" class="field-error">{{ guestErrors.relationship }}</small></div>
          <div class="field"><label for="edit-phone">Telefone</label><input id="edit-phone" v-model="guestForm.phone" type="tel" :disabled="guestMode === 'view'"></div>
          <div class="field"><label for="edit-presence">Presença</label><input id="edit-presence" :value="presenceStatus(guestForm).label" disabled></div>
        </div>
        <div class="modal-actions"><button class="button quiet" type="button" @click="closeGuest">{{ guestMode === 'view' ? 'Fechar' : 'Cancelar' }}</button><button v-if="guestMode !== 'view'" class="button primary" type="submit" :disabled="saving">Salvar alterações</button></div>
      </form>
    </ModalDialog>
    <ModalDialog v-if="confirmation" aria-labelledby="confirmation-title" @dismiss="answer(false)">
      <div class="section-mark">✦</div><h2 id="confirmation-title">{{ confirmation.title }}</h2><p>{{ confirmation.message }}</p><div class="modal-actions"><button class="button quiet" type="button" @click="answer(false)">Cancelar</button><button class="button primary" type="button" @click="answer(true)">{{ confirmation.confirmText }}</button></div>
    </ModalDialog>
    <div v-if="toastMessage" class="toast" :class="{ 'toast-error': toastError }" role="status">{{ toastMessage }}</div>
  </div>
</template>
