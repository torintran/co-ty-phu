#!/usr/bin/env bash
set -euo pipefail

IMAGE_NAME="${IMAGE_NAME:-co-ty-phu}"
IMAGE_TAG="${IMAGE_TAG:-local}"
NAMESPACE="${NAMESPACE:-co-ty-phu}"
PUSH_IMAGE="${PUSH_IMAGE:-false}"
APPLY_INGRESS="${APPLY_INGRESS:-false}"

FULL_IMAGE="${IMAGE_NAME}:${IMAGE_TAG}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

require_cmd() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "Error: required command '$1' not found in PATH." >&2
    exit 1
  fi
}

require_cmd docker
require_cmd kubectl

echo "==> Building Docker image: ${FULL_IMAGE}"
docker build -t "${FULL_IMAGE}" "${ROOT_DIR}"

CONTEXT="$(kubectl config current-context 2>/dev/null || true)"
echo "==> Detected kubectl context: ${CONTEXT:-<none>}"

if [[ "${PUSH_IMAGE}" == "true" ]]; then
  echo "==> Pushing image: ${FULL_IMAGE}"
  docker push "${FULL_IMAGE}"
else
  case "${CONTEXT}" in
    kind-*)
      KIND_CLUSTER="${CONTEXT#kind-}"
      require_cmd kind
      echo "==> Loading image into kind cluster '${KIND_CLUSTER}'"
      kind load docker-image "${FULL_IMAGE}" --name "${KIND_CLUSTER}"
      ;;
    minikube*)
      require_cmd minikube
      echo "==> Loading image into minikube"
      minikube image load "${FULL_IMAGE}"
      ;;
    k3d-*)
      K3D_CLUSTER="${CONTEXT#k3d-}"
      require_cmd k3d
      echo "==> Importing image into k3d cluster '${K3D_CLUSTER}'"
      k3d image import "${FULL_IMAGE}" -c "${K3D_CLUSTER}"
      ;;
    docker-desktop|rancher-desktop|colima*)
      echo "==> Using local Docker daemon directly (${CONTEXT})"
      ;;
    *)
      if command -v k3s >/dev/null 2>&1; then
        echo "==> Importing image into k3s containerd"
        if k3s ctr version >/dev/null 2>&1; then
          docker save "${FULL_IMAGE}" | k3s ctr images import -
        else
          docker save "${FULL_IMAGE}" | sudo k3s ctr images import -
        fi
      elif command -v microk8s >/dev/null 2>&1; then
        echo "==> Importing image into microk8s containerd"
        if microk8s ctr version >/dev/null 2>&1; then
          docker save "${FULL_IMAGE}" | microk8s ctr image import -
        else
          docker save "${FULL_IMAGE}" | sudo microk8s ctr image import -
        fi
      elif command -v ctr >/dev/null 2>&1; then
        echo "==> Importing image into containerd (k8s.io namespace)"
        if ctr -n k8s.io version >/dev/null 2>&1; then
          docker save "${FULL_IMAGE}" | ctr -n k8s.io images import -
        else
          docker save "${FULL_IMAGE}" | sudo ctr -n k8s.io images import -
        fi
      else
        echo "==> Context '${CONTEXT:-unknown}' not auto-loaded; set PUSH_IMAGE=true if using a remote cluster."
      fi
      ;;
  esac
fi

apply_manifest() {
  local file="$1"
  if [[ "${NAMESPACE}" == "co-ty-phu" ]]; then
    kubectl apply -f "${file}"
  else
    sed "s/namespace: co-ty-phu/namespace: ${NAMESPACE}/g" "${file}" | kubectl apply -f -
  fi
}

echo "==> Applying Kubernetes manifests to namespace '${NAMESPACE}'"
if [[ "${NAMESPACE}" == "co-ty-phu" ]]; then
  kubectl apply -f "${ROOT_DIR}/k8s/namespace.yaml"
else
  kubectl create namespace "${NAMESPACE}" --dry-run=client -o yaml | kubectl apply -f -
fi

apply_manifest "${ROOT_DIR}/k8s/deployment.yaml"
apply_manifest "${ROOT_DIR}/k8s/service.yaml"

if [[ "${APPLY_INGRESS}" == "true" ]]; then
  echo "==> Applying Ingress manifest"
  apply_manifest "${ROOT_DIR}/k8s/ingress.yaml"
fi

if [[ "${FULL_IMAGE}" != "co-ty-phu:local" ]]; then
  echo "==> Updating deployment image to ${FULL_IMAGE}"
  kubectl -n "${NAMESPACE}" set image deployment/co-ty-phu "co-ty-phu=${FULL_IMAGE}"
fi

echo "==> Restarting deployment and waiting for rollout"
kubectl -n "${NAMESPACE}" rollout restart deployment/co-ty-phu
kubectl -n "${NAMESPACE}" rollout status deployment/co-ty-phu --timeout=120s

echo ""
echo "==> Current status in namespace '${NAMESPACE}':"
kubectl -n "${NAMESPACE}" get pods,svc -l app.kubernetes.io/name=co-ty-phu

echo ""
echo "==> Deployment complete! Access the app via:"
echo "    NodePort:     http://localhost:30081"
echo "    Port-forward: kubectl -n ${NAMESPACE} port-forward svc/co-ty-phu 8081:80"
echo "    Cluster DNS:  http://co-ty-phu.${NAMESPACE}.svc.cluster.local:80 (Cloudflare Tunnel)"
if [[ "${APPLY_INGRESS}" == "true" ]]; then
  echo "    Ingress:      http://co-ty-phu.local (ensure co-ty-phu.local is in /etc/hosts)"
fi
