<template>
  <Transition name="queue-drop" @after-leave="onPanelAfterLeave">
    <aside
      v-if="jobs.length && !panelLeaving"
      class="upload-queue"
      aria-live="polite"
    >
      <header>
        <div>
          <span class="eyebrow">TRANSFER LOG</span>
          <strong>上传队列</strong>
        </div>
        <span>{{ headerStatus }}</span>
      </header>
      <TransitionGroup
        name="queue-row"
        tag="div"
        class="queue-list"
        @leave="onRowLeave"
      >
        <article v-for="job in jobs" :key="job.id" class="queue-item">
          <div class="queue-row">
            <span class="queue-name" :title="job.file.name">{{
              job.file.name
            }}</span>
            <button
              v-if="!['done', 'error', 'cancelled'].includes(job.status)"
              type="button"
              aria-label="取消上传"
              @click="cancel(job)"
            >
              取消
            </button>
            <button
              v-else-if="job.status === 'error'"
              type="button"
              @click="retry(job)"
            >
              重试
            </button>
          </div>
          <a-progress
            :percent="job.progress"
            :status="job.status === 'error' ? 'exception' : undefined"
            :show-info="false"
            size="small"
          />
          <div class="queue-meta">
            <span>{{ statusText(job) }}</span>
            <span>{{ formatBytes(job.file.size) }}</span>
          </div>
        </article>
      </TransitionGroup>
    </aside>
  </Transition>
</template>

<script setup>
import { computed, onBeforeUnmount, ref } from "vue";
import { uploadFile } from "../services/upload";
import { formatBytes } from "../utils/files";
import { SUCCESS_HOLD_MS, decideDismiss } from "../utils/uploadDismiss";

const emit = defineEmits(["finished"]);
const jobs = ref([]);
const panelLeaving = ref(false);
const dismissTimers = new Map();
const activeCount = computed(
  () =>
    jobs.value.filter(
      (job) => !["done", "error", "cancelled"].includes(job.status),
    ).length,
);
const headerStatus = computed(() => {
  if (jobs.value.length && jobs.value.every((job) => job.status === "done")) {
    return "已完成";
  }
  return `${activeCount.value} 项进行中`;
});

const labels = {
  queued: "等待处理",
  hashing: "正在生成内容指纹",
  presigning: "正在申请安全通道",
  uploading: "正在直传 OSS",
  completing: "正在归档",
  done: "上传完成",
  error: "上传失败",
  cancelled: "已取消",
};

function statusText(job) {
  if (job.instant) return "秒传完成 · 已存在相同内容";
  if (job.error) return job.error;
  return labels[job.status] || job.status;
}

function clearDismissTimer(id) {
  const timer = dismissTimers.get(id);
  if (!timer) return;
  clearTimeout(timer);
  dismissTimers.delete(id);
}

function scheduleDismiss(job) {
  clearDismissTimer(job.id);
  job.dismissDue = false;
  dismissTimers.set(
    job.id,
    setTimeout(() => onDismissDue(job), SUCCESS_HOLD_MS),
  );
}

function onRowLeave(el) {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const duration = reduce ? "0.01s" : "0.28s";
  el.style.overflow = "hidden";
  el.style.maxHeight = `${el.scrollHeight}px`;
  void el.offsetHeight;
  el.style.transition = `max-height ${duration} ease, padding-top ${duration} ease, padding-bottom ${duration} ease, border-bottom-width ${duration} ease, opacity ${duration} ease`;
  el.style.maxHeight = "0px";
  el.style.paddingTop = "0px";
  el.style.paddingBottom = "0px";
  el.style.borderBottomWidth = "0px";
  el.style.opacity = "0";
}

function onDismissDue(job) {
  dismissTimers.delete(job.id);
  if (panelLeaving.value) return;
  if (!jobs.value.some((item) => item.id === job.id)) return;
  job.dismissDue = true;
  const action = decideDismiss(jobs.value);
  if (action === "panel") {
    panelLeaving.value = true;
    return;
  }
  if (action === "row") {
    jobs.value = jobs.value.filter((item) => item.id !== job.id);
  }
}

function onPanelAfterLeave() {
  if (!panelLeaving.value) return;
  dismissTimers.forEach((timer) => clearTimeout(timer));
  dismissTimers.clear();
  jobs.value = [];
  panelLeaving.value = false;
}

async function run(job) {
  clearDismissTimer(job.id);
  job.dismissDue = false;
  job.status = "queued";
  job.progress = 0;
  job.error = "";
  job.instant = false;
  try {
    await uploadFile(job.file, {
      onCancelReady(cancel) {
        job.cancel = cancel;
      },
      onState(status, progress, instant) {
        job.status = status;
        job.progress = progress;
        job.instant = instant;
      },
    });
    emit("finished", job.file);
    if (panelLeaving.value) return;
    if (!jobs.value.some((item) => item.id === job.id)) return;
    scheduleDismiss(job);
  } catch (error) {
    if (error?.name === "AbortError" || job.status === "cancelled") return;
    job.status = "error";
    job.error = error?.message || "上传失败";
  }
}

function addFiles(files) {
  if (panelLeaving.value) {
    panelLeaving.value = false;
    jobs.value.forEach((job) => {
      if (job.status === "done") scheduleDismiss(job);
    });
  }
  Array.from(files).forEach((file) => {
    const job = {
      id: `${Date.now()}-${crypto.randomUUID?.() || Math.random()}`,
      file,
      status: "queued",
      progress: 0,
      cancel: null,
      error: "",
      instant: false,
    };
    jobs.value.unshift(job);
    run(job);
  });
}

function cancel(job) {
  clearDismissTimer(job.id);
  job.dismissDue = false;
  job.status = "cancelled";
  job.cancel?.();
}

function retry(job) {
  run(job);
}

onBeforeUnmount(() => {
  dismissTimers.forEach((timer) => clearTimeout(timer));
  dismissTimers.clear();
});

defineExpose({ addFiles });
</script>

<style lang="less" scoped>
.upload-queue {
  position: fixed;
  right: 24px;
  bottom: 24px;
  z-index: 40;
  width: min(390px, calc(100vw - 32px));
  overflow: hidden;
  color: #f3efe5;
  background: #18211e;
  border: 1px solid #35423d;
  box-shadow: 0 22px 60px rgba(17, 24, 21, 0.3);
}

header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 18px 20px;
  border-bottom: 1px solid #35423d;

  div {
    display: grid;
    gap: 3px;
  }

  > span {
    color: #a8b2ab;
    font-size: 12px;
  }
}

.eyebrow {
  color: #d89b5c;
  font-family: "Courier New", monospace;
  font-size: 9px;
  letter-spacing: 0.16em;
}

.queue-list {
  max-height: 310px;
  overflow: auto;
}

.queue-item {
  max-height: 180px;
  padding: 14px 20px;
  overflow: hidden;
  border-bottom: 1px solid rgba(255, 255, 255, 0.07);
}

.queue-drop-leave-active {
  transition:
    transform 0.48s cubic-bezier(0.55, 0, 1, 0.45),
    opacity 0.48s ease;
}

.queue-drop-leave-to {
  transform: translateY(calc(100% + 24px));
  opacity: 0;
}

.queue-row-move {
  transition: transform 0.28s ease;
}

.queue-row-leave-active {
  overflow: hidden;
  transition:
    max-height 0.28s ease,
    padding-top 0.28s ease,
    padding-bottom 0.28s ease,
    border-bottom-width 0.28s ease,
    opacity 0.22s ease;
}

.queue-row-leave-to {
  max-height: 0;
  padding-top: 0;
  padding-bottom: 0;
  border-bottom-width: 0;
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .queue-drop-leave-active,
  .queue-row-move,
  .queue-row-leave-active {
    transition-duration: 0.01s;
  }
}

.queue-row,
.queue-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.queue-name {
  overflow: hidden;
  font-size: 13px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

button {
  padding: 0;
  color: #d89b5c;
  font-size: 11px;
  background: none;
  border: 0;
  cursor: pointer;
}

.queue-meta {
  margin-top: 5px;
  color: #8f9b94;
  font-size: 10px;
}
</style>
