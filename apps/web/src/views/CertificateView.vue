<script setup lang="ts">
import { ref } from 'vue'
import { CERTIFICATE_PATH, useCertificate } from '../composables/useCertificate'

/**
 * How to make a phone or computer trust Pond (docs/install.md, step 7). Open to anyone who
 * reaches Pond: a device needs it before it can be trusted, and the certificate is public.
 */
const { fingerprint, checked } = useCertificate()

const agent = navigator.userAgent
const open = ref(
  /iPhone|iPad/.test(agent)
    ? 'ios'
    : /Android/.test(agent)
      ? 'android'
      : /Mac/.test(agent)
        ? 'mac'
        : /Windows/.test(agent)
          ? 'windows'
          : undefined,
)
</script>

<template>
  <h1 class="text-h5 mb-3">Set up a phone or computer</h1>

  <p v-if="checked && !fingerprint" class="mb-4">
    This Pond has no certificate to download here. If your browser shows no warning, there is
    nothing to do.
  </p>

  <template v-if="fingerprint">
    <p class="mb-3">
      Your browser warns about Pond until the device is told to trust Pond's certificate.
    </p>
    <v-alert type="warning" variant="tonal" density="compact" class="mb-3">
      Trusting it lets your Pond computer vouch for <strong>any website</strong> on this device. Do
      it only if you trust everyone with access to that computer.
    </v-alert>

    <v-btn color="primary" block prepend-icon="mdi-download" :href="CERTIFICATE_PATH" class="mb-4">
      Get the certificate
    </v-btn>

    <h2 class="text-subtitle-1 mb-1">Check the code before you trust it</h2>
    <p class="text-body-2 mb-2">
      The code on the device must match this one, shown on a computer that <em>already</em> trusts
      Pond. Don't compare with this page on the new device: someone on your network could have
      changed both.
    </p>
    <p class="text-body-2 font-weight-medium mb-4 code" aria-label="Certificate code (SHA-256)">
      {{ fingerprint }}
    </p>

    <v-expansion-panels v-model="open" variant="accordion">
      <v-expansion-panel value="ios" title="iPhone and iPad">
        <v-expansion-panel-text>
          <ol class="pl-4">
            <li>
              Open this page in Safari and select <strong>Get the certificate</strong>. Allow it.
            </li>
            <li>
              In <strong>Settings</strong>, tap <strong>Profile Downloaded</strong>. Under
              <strong>More Details</strong>, check the code (SHA-256), then
              <strong>Install</strong>.
            </li>
            <li>
              Go to <strong>Settings → General → About → Certificate Trust Settings</strong> and
              turn on full trust for it. It doesn't work until you do.
            </li>
          </ol>
        </v-expansion-panel-text>
      </v-expansion-panel>
      <v-expansion-panel value="android" title="Android">
        <v-expansion-panel-text>
          <p>Menus differ between phones.</p>
          <ol class="pl-4">
            <li>Select <strong>Get the certificate</strong>.</li>
            <li>
              In Settings, search for <strong>CA certificate</strong>, choose to install one and
              pick the file. The phone will warn you.
            </li>
          </ol>
        </v-expansion-panel-text>
      </v-expansion-panel>
      <v-expansion-panel value="mac" title="Mac">
        <v-expansion-panel-text>
          <ol class="pl-4">
            <li>Select <strong>Get the certificate</strong> and open the file.</li>
            <li>
              In Keychain Access, open the certificate (its name starts
              <strong>Caddy Local Authority</strong>), check the code, and under
              <strong>Trust</strong> choose <strong>Always Trust</strong>.
            </li>
          </ol>
        </v-expansion-panel-text>
      </v-expansion-panel>
      <v-expansion-panel value="windows" title="Windows">
        <v-expansion-panel-text>
          <ol class="pl-4">
            <li>Select <strong>Get the certificate</strong> and open the file.</li>
            <li>
              Select <strong>Install Certificate</strong>, choose <strong>Current User</strong>, and
              put it in <strong>Trusted Root Certification Authorities</strong>.
            </li>
          </ol>
        </v-expansion-panel-text>
      </v-expansion-panel>
    </v-expansion-panels>
    <p class="text-caption text-medium-emphasis mt-3">
      Close and reopen the browser afterwards. Firefox may keep its own list of certificates.
    </p>
  </template>

  <v-btn to="/" variant="text" block class="mt-4">Back to Pond</v-btn>
</template>

<style scoped>
.code {
  font-family: monospace;
  word-spacing: 0.1em;
}
</style>
