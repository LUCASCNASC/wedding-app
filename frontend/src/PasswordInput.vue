<script setup>
import { ref } from 'vue';

defineOptions({ inheritAttrs: false });
const model = defineModel({ type: String, default: '' });
const visible = ref(false);
</script>

<template>
  <div class="password-input">
    <input v-bind="$attrs" v-model="model" :type="visible ? 'text' : 'password'">
    <button type="button" class="password-toggle" :aria-pressed="visible" :aria-label="visible ? 'Ocultar senha' : 'Mostrar senha'" @click="visible = !visible">{{ visible ? 'Ocultar' : 'Mostrar' }}</button>
  </div>
</template>
