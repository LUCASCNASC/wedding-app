<script setup>
import { onMounted, ref } from 'vue';

const emit = defineEmits(['dismiss']);
const dialog = ref(null);

onMounted(() => dialog.value.showModal());
</script>

<template>
  <dialog ref="dialog" class="modal" @cancel.prevent="emit('dismiss')" @click.self="emit('dismiss')">
    <slot />
  </dialog>
</template>
