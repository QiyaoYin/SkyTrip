<template>
  <view class="range-control">
    <view class="range-selection">
      {{ labels[selection[0]] }}<text v-if="selection[0] !== selection[1]"> – {{ labels[selection[1]] }}</text>
    </view>
    <view class="range-touch" @touchstart.stop="start" @touchmove.stop.prevent="move"
      @touchend.stop="finish" @touchcancel.stop="finish">
      <view class="range-track">
        <view class="range-fill" :style="{ left: percent(position(0)), right: percent(max - position(1)) }" />
        <view v-for="index in [0, 1]" :key="index" class="range-thumb"
          :class="{ dragging: active === index }" :style="{ left: percent(position(index)) }" />
      </view>
    </view>
    <view v-if="ticks.length" class="range-ticks">
      <text v-for="(tick, index) in ticks" :key="tick" class="range-tick"
        :style="{ left: index / (ticks.length - 1) * 100 + '%' }">{{ tick }}</text>
    </view>
  </view>
</template>

<script setup>
import { computed, getCurrentInstance, onMounted, ref } from 'vue'

const props = defineProps({
  modelValue: { type: Array, required: true },
  max: { type: Number, required: true },
  labels: { type: Array, required: true },
  ticks: { type: Array, default: () => [] },
})
const emit = defineEmits(['update:modelValue', 'dragging'])
const instance = getCurrentInstance()
const active = ref(-1)
const thumb = ref(null)
let bounds, startX, pointer, gesture = 0
const selection = computed(() => [0, 1].map(index => Math.round(position(index))))
const percent = value => value / props.max * 100 + '%'

function position(index) {
  return active.value === index && thumb.value !== null ? thumb.value : props.modelValue[index]
}

function measure(callback) {
  uni.createSelectorQuery().in(instance.proxy).select('.range-track').boundingClientRect(rect => {
    if (rect?.width) bounds = rect
    callback?.()
  }).exec()
}

onMounted(() => measure())

function update() {
  if (!bounds || !Number.isFinite(pointer)) return
  const [low, high] = props.modelValue
  const startValue = (startX - bounds.left) / bounds.width * props.max
  const change = (pointer - startX) / bounds.width * props.max
  if (active.value < 0) {
    if (low === high && Math.abs(startValue - low) < 0.5 && !change) return
    active.value = low === high ? (startValue + change < low ? 0 : 1) :
      Math.abs(startValue - low) <= Math.abs(startValue - high) ? 0 : 1
  }
  const selected = props.modelValue[active.value]
  const nearThumb = Math.abs(startValue - selected) * bounds.width / props.max < 12
  const value = (nearThumb ? selected : startValue) + change
  thumb.value = active.value === 0 ? Math.max(0, Math.min(high, value)) :
    Math.max(low, Math.min(props.max, value))
}

function start(event) {
  const version = ++gesture
  startX = pointer = event.touches[0]?.clientX
  emit('dragging', true)
  if (bounds) update()
  else measure(() => { if (version === gesture) update() })
}

function move(event) {
  pointer = event.touches[0]?.clientX
  update()
}

function finish(event) {
  gesture++
  const finalX = event.changedTouches?.[0]?.clientX
  if (Number.isFinite(finalX)) pointer = finalX
  update()
  if (active.value !== -1) emit('update:modelValue', selection.value)
  active.value = -1
  thumb.value = null
  emit('dragging', false)
}
</script>

<style scoped>
.range-control { position: relative; }
.range-selection { position: absolute; right: 0; top: -22px; color: #225982; font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums; }
.range-touch { display: flex; height: 38px; padding: 0 12px; align-items: center; touch-action: none; }
.range-track { position: relative; width: 100%; height: 5px; border-radius: 5px; background: #dfebf5; }
.range-fill { position: absolute; inset: 0; border-radius: inherit; background: linear-gradient(90deg, #64a9dc, #3279b5); }
.range-thumb { position: absolute; top: 50%; width: 21px; height: 21px; transform: translate(-50%, -50%); border: 2px solid #337ab6; border-radius: 50%; background: #fff; box-shadow: 0 2px 5px #17355030; box-sizing: border-box; }
.range-thumb.dragging { z-index: 2; box-shadow: 0 0 0 4px #529ed52b; }
.range-ticks { position: relative; height: 14px; margin: 0 12px; color: #556c81; font-size: 10px; }
.range-tick { position: absolute; transform: translateX(-50%); line-height: 14px; white-space: nowrap; }
</style>
