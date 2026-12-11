<script setup lang="ts">
import { computed } from 'vue'
import { renderLatexToHtml } from '@/utils/latex'

const props = withDefaults(
  defineProps<{
    latex: string
    block?: boolean
  }>(),
  {
    block: false,
  },
)

const renderedHtml = computed(() => renderLatexToHtml(props.latex, props.block))
</script>

<template>
  <!-- eslint-disable vue/no-v-html -->
  <div v-if="block" class="overflow-x-auto py-0.5 text-[#181524]" v-html="renderedHtml" />
  <span v-else class="inline-block align-middle text-[#181524]" v-html="renderedHtml" />
  <!-- eslint-enable vue/no-v-html -->
</template>
