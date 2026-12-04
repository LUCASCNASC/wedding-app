<script setup>
import { ref, onMounted } from 'vue';
import { api } from './api';
import ModalDialog from './ModalDialog.vue';

const guest = ref(null);
const loading = ref(false);
const error = ref('');
const selected = ref(null);
const directRef = location.pathname.startsWith('/convite/')
  ? decodeURIComponent(location.pathname.slice('/convite/'.length))
  : '';

async function respondToInvite(confirmed) {
  loading.value = true;
  error.value = '';
  try {
    const action = confirmed ? 'confirm' : 'decline';
    guest.value = await api(`/public/invites/${encodeURIComponent(selected.value.ref)}/${action}`, { method: 'POST' });
    selected.value = null;
  } catch (err) {
    error.value = err.message;
    if (err.status === 409 && err.data?.guest) {
      guest.value = err.data.guest;
      selected.value = null;
    }
  } finally {
    loading.value = false;
  }
}

onMounted(async () => {
  if (directRef) {
    loading.value = true;
    try {
      guest.value = await api(`/public/invites/${encodeURIComponent(directRef)}`);
    } catch (err) {
      error.value = err.message;
    } finally {
      loading.value = false;
    }
  }
});

</script>

<template>
  <div class="invitation">
    <header class="invite-header">
      <span class="wordmark">entre<span>laços</span><i>.</i></span>
      <span class="header-note">UM DIA PARA CELEBRAR O AMOR</span>
    </header>

    <main class="invite-layout">
      <section class="invite-hero">
        <div class="hero-ornament" aria-hidden="true">✳</div>
        <p class="eyebrow light">UM CONVITE ESPECIAL PARA VOCÊ</p>
        <h1>Gabrielle<br><em>&amp; Lucas</em></h1>
        <p class="hero-copy">Vamos nos casar e queremos você ao nosso lado neste dia tão especial. Sua presença vai torná-lo ainda mais inesquecível.</p>
        <div class="hero-flower" aria-hidden="true">✺</div>
      </section>

      <section class="invite-content">
        <div class="invite-card">
          <div class="section-mark" aria-hidden="true">✦</div>
          <p class="eyebrow">CONFIRMAÇÃO DE PRESENÇA</p>
          <h2>Você faz parte<br><em>dessa história.</em></h2>
          <p v-if="directRef" class="subtle">Confirme sua presença. Estamos ansiosos para celebrar com você!</p>
          <p v-else class="subtle">Para confirmar sua presença, acesse o link individual enviado pelos anfitriões.</p>

          <p v-if="error && !selected" class="alert error" role="alert">{{ error }}</p>
          <p v-if="loading && !selected" class="subtle" role="status">Carregando...</p>
          <div v-if="guest" class="search-results" aria-live="polite">
            <p class="result-label">SEU CONVITE</p>
            <div class="invite-guest">
              <strong class="invite-guest-name">{{ guest.name }}</strong>
              <span v-if="guest.presence_responded" class="badge" :class="guest.confirmed_presence ? 'confirmed' : 'declined'">{{ guest.confirmed_presence ? '✓ Confirmado' : 'Não confirmado' }}</span>
              <button v-else class="button primary invite-confirm-button" type="button" @click="selected = guest">Confirmar presença</button>
            </div>
          </div>
          <p class="invite-footer">FEITO COM AMOR <span>♥</span> PARA UM DIA INESQUECÍVEL</p>
        </div>
      </section>
    </main>

    <ModalDialog v-if="selected" aria-labelledby="confirm-title" @dismiss="!loading && (selected = null)">
        <div class="section-mark">✦</div>
        <p class="eyebrow">QUASE LÁ</p>
        <h2 id="confirm-title">Vamos celebrar?</h2>
        <p class="invite-modal-question">Qual é a resposta de <strong>{{ selected.name }}</strong> ao convite?</p>
        <p v-if="error" class="alert error" role="alert">{{ error }}</p>
        <div class="invite-response-actions">
          <button class="button primary" type="button" :disabled="loading" @click="respondToInvite(true)">Sim, confirmar</button>
          <button class="button danger" type="button" :disabled="loading" @click="respondToInvite(false)">Não confirmar</button>
          <button class="button quiet" type="button" :disabled="loading" @click="selected = null">Cancelar</button>
        </div>
    </ModalDialog>
  </div>
</template>
