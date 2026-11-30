<script setup>
import { ref, onMounted } from 'vue';
import { api } from './api';
import ModalDialog from './ModalDialog.vue';

const query = ref(new URLSearchParams(location.search).get('q') || '');
const guests = ref([]);
const searched = ref(false);
const limited = ref(false);
const loading = ref(false);
const error = ref('');
const selected = ref(null);
const directRef = location.pathname.startsWith('/convite/')
  ? decodeURIComponent(location.pathname.slice('/convite/'.length))
  : '';

async function search() {
  error.value = '';
  if (query.value.trim().length < 3) {
    error.value = 'Digite pelo menos 3 letras para buscar.';
    return;
  }
  loading.value = true;
  try {
    const result = await api(`/public/guests?q=${encodeURIComponent(query.value.trim())}`);
    guests.value = result.items;
    limited.value = result.limited;
    searched.value = true;
  } catch (err) {
    error.value = err.message;
  } finally {
    loading.value = false;
  }
}

async function confirmPresence() {
  loading.value = true;
  error.value = '';
  try {
    const updated = await api(`/public/invites/${encodeURIComponent(selected.value.ref)}/confirm`, { method: 'POST' });
    guests.value = guests.value.map((guest) => guest.ref === updated.ref ? updated : guest);
    selected.value = null;
  } catch (err) {
    error.value = err.message;
  } finally {
    loading.value = false;
  }
}

onMounted(async () => {
  if (directRef) {
    loading.value = true;
    try {
      guests.value = [await api(`/public/invites/${encodeURIComponent(directRef)}`)];
      searched.value = true;
    } catch (err) {
      error.value = err.message;
    } finally {
      loading.value = false;
    }
  } else if (query.value.trim().length >= 3) {
    await search();
  }
});

</script>

<template>
  <div class="invitation">
    <header class="invite-header">
      <a class="wordmark" href="/" aria-label="Página inicial">entre<span>laços</span><i>.</i></a>
      <span class="header-note">UM DIA PARA CELEBRAR O AMOR</span>
    </header>

    <main class="invite-layout">
      <section class="invite-hero">
        <div class="hero-ornament" aria-hidden="true">✳</div>
        <p class="eyebrow light">UM CONVITE ESPECIAL PARA VOCÊ</p>
        <h1>O amor merece<br><em>ser celebrado.</em></h1>
        <p class="hero-copy">Estamos preparando um dia inesquecível e a sua presença vai torná-lo ainda mais especial.</p>
        <div class="hero-bottom">
          <span class="hero-line"></span>
          <span>COM CARINHO, PARA VOCÊ</span>
        </div>
        <div class="hero-flower" aria-hidden="true">✺</div>
      </section>

      <section class="invite-content">
        <div class="invite-card">
          <div class="section-mark" aria-hidden="true">✦</div>
          <p class="eyebrow">CONFIRMAÇÃO DE PRESENÇA</p>
          <h2>Você faz parte<br><em>dessa história.</em></h2>
          <p class="subtle">Encontre seu nome na lista e confirme sua presença. Estamos ansiosos para celebrar com você!</p>

          <form v-if="!directRef" class="search-form" @submit.prevent="search">
            <label for="guest-search">Seu nome</label>
            <div class="search-row">
              <input id="guest-search" v-model="query" type="search" placeholder="Digite pelo menos 3 letras" minlength="3" required>
              <button class="button primary" :disabled="loading" type="submit">Buscar <span aria-hidden="true">↗</span></button>
            </div>
          </form>

          <p v-if="error" class="alert error" role="alert">{{ error }}</p>
          <p v-if="loading && !selected" class="subtle" role="status">Carregando...</p>
          <div v-if="searched" class="search-results" aria-live="polite">
            <p class="result-label">{{ directRef ? 'SEU CONVITE' : 'RESULTADOS DA BUSCA' }}</p>
            <p v-if="!guests.length" class="subtle">Nenhum nome encontrado. Tente escrever outra parte do seu nome.</p>
            <div v-for="guest in guests" :key="guest.ref" class="invite-guest">
              <span class="guest-avatar" aria-hidden="true">✦</span>
              <strong>{{ guest.name }}</strong>
              <span v-if="guest.confirmed_presence" class="badge confirmed">✓ Confirmado</span>
              <button v-else class="button outline small" type="button" @click="selected = guest">Confirmar presença</button>
            </div>
            <p v-if="limited" class="subtle">Muitos resultados. Refine a busca.</p>
          </div>
          <p class="invite-footer">FEITO COM AMOR <span>♥</span> PARA UM DIA INESQUECÍVEL</p>
        </div>
      </section>
    </main>

    <ModalDialog v-if="selected" aria-labelledby="confirm-title" @dismiss="selected = null">
        <div class="section-mark">✦</div>
        <p class="eyebrow">QUASE LÁ</p>
        <h2 id="confirm-title">Vamos celebrar?</h2>
        <p>Confirmar a presença de <strong>{{ selected.name }}</strong> no casamento?</p>
        <p class="subtle">Após confirmar, não é possível desfazer por esta página.</p>
        <p v-if="error" class="alert error" role="alert">{{ error }}</p>
        <div class="modal-actions">
          <button class="button quiet" type="button" @click="selected = null">Cancelar</button>
          <button class="button primary" type="button" :disabled="loading" @click="confirmPresence">Sim, confirmar</button>
        </div>
    </ModalDialog>
  </div>
</template>
