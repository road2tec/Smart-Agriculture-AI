/*
  ESP32-CAM (AI-Thinker) image source for fruit disease detection.
  Arduino IDE board: "AI Thinker ESP32-CAM".

  http://<ip>/capture          one JPEG
  http://<ip>/status           health information (JSON)
  http://<ip>/config?res=VGA   QVGA | VGA | SVGA | XGA | UXGA
  http://<ip>:81/stream        MJPEG live stream
*/
#include <WiFi.h>
#include <WiFiUdp.h>
#include <Preferences.h>
#include <esp_camera.h>
#include <esp_http_server.h>
#include <img_converters.h>

#include "camera_pins.h"
#if __has_include("secrets.h")
#include "secrets.h"
#else
#include "secrets.example.h"
#endif

struct Resolution {
  const char* name;
  framesize_t size;
};
const Resolution RESOLUTIONS[] = {
    {"QVGA", FRAMESIZE_QVGA}, {"VGA", FRAMESIZE_VGA}, {"SVGA", FRAMESIZE_SVGA}, {"XGA", FRAMESIZE_XGA}, {"UXGA", FRAMESIZE_UXGA}};

httpd_handle_t apiServer = nullptr;
httpd_handle_t streamServer = nullptr;
Preferences store;
const char* resolutionName = "VGA";
bool cameraReady = false;
bool softwareJpeg = false;  // true for sensors without a JPEG encoder (fixed VGA)

struct Jpeg {
  uint8_t* data = nullptr;
  size_t length = 0;
  camera_fb_t* frame = nullptr;  // set when the data belongs to the camera driver
};

bool grabJpeg(Jpeg& jpeg) {
  camera_fb_t* frame = esp_camera_fb_get();
  if (!frame) return false;
  if (frame->format == PIXFORMAT_JPEG) {
    jpeg.data = frame->buf;
    jpeg.length = frame->len;
    jpeg.frame = frame;
    return true;
  }
  bool converted = frame2jpg(frame, 80, &jpeg.data, &jpeg.length);
  esp_camera_fb_return(frame);
  return converted;
}

void releaseJpeg(Jpeg& jpeg) {
  if (jpeg.frame) esp_camera_fb_return(jpeg.frame);
  else free(jpeg.data);
  jpeg = Jpeg();
}

const Resolution* findResolution(const char* name) {
  for (const Resolution& r : RESOLUTIONS) {
    if (strcasecmp(r.name, name) == 0) {
      if (!psramFound() && r.size > FRAMESIZE_SVGA) return nullptr;
      if (softwareJpeg && r.size != (psramFound() ? FRAMESIZE_VGA : FRAMESIZE_QVGA)) return nullptr;
      return &r;
    }
  }
  return nullptr;
}

bool setResolution(const char* name) {
  const Resolution* r = findResolution(name);
  sensor_t* sensor = esp_camera_sensor_get();
  if (!r || !sensor || sensor->set_framesize(sensor, r->size) != 0) return false;
  resolutionName = r->name;
  return true;
}

bool startCamera() {
  camera_config_t config = {};
  config.ledc_channel = LEDC_CHANNEL_0;
  config.ledc_timer = LEDC_TIMER_0;
  config.pin_d0 = CAM_PIN_D0;
  config.pin_d1 = CAM_PIN_D1;
  config.pin_d2 = CAM_PIN_D2;
  config.pin_d3 = CAM_PIN_D3;
  config.pin_d4 = CAM_PIN_D4;
  config.pin_d5 = CAM_PIN_D5;
  config.pin_d6 = CAM_PIN_D6;
  config.pin_d7 = CAM_PIN_D7;
  config.pin_xclk = CAM_PIN_XCLK;
  config.pin_pclk = CAM_PIN_PCLK;
  config.pin_vsync = CAM_PIN_VSYNC;
  config.pin_href = CAM_PIN_HREF;
  config.pin_sccb_sda = CAM_PIN_SIOD;
  config.pin_sccb_scl = CAM_PIN_SIOC;
  config.pin_pwdn = CAM_PIN_PWDN;
  config.pin_reset = CAM_PIN_RESET;
  config.xclk_freq_hz = 20000000;
  config.pixel_format = PIXFORMAT_JPEG;
  // Allocate buffers for the largest size we may switch to later.
  config.frame_size = psramFound() ? FRAMESIZE_UXGA : FRAMESIZE_SVGA;
  config.jpeg_quality = 12;
  config.fb_count = psramFound() ? 2 : 1;
  config.fb_location = psramFound() ? CAMERA_FB_IN_PSRAM : CAMERA_FB_IN_DRAM;
  config.grab_mode = psramFound() ? CAMERA_GRAB_LATEST : CAMERA_GRAB_WHEN_EMPTY;

  esp_err_t error = esp_camera_init(&config);
  if (error == ESP_ERR_NOT_SUPPORTED) {  // no JPEG on this sensor: take raw pictures and encode here
    Serial.println("[camera] sensor has no JPEG, encoding on the ESP32");
    esp_camera_deinit();
    softwareJpeg = true;
    config.pixel_format = PIXFORMAT_RGB565;
    config.frame_size = psramFound() ? FRAMESIZE_VGA : FRAMESIZE_QVGA;
    config.xclk_freq_hz = 10000000;
    error = esp_camera_init(&config);
  }
  if (error != ESP_OK) {
    Serial.printf("[camera] init failed 0x%x - check the ribbon cable and 5V supply\n", error);
    return false;
  }
  Serial.printf("[camera] ready, sensor 0x%x\n", esp_camera_sensor_get()->id.PID);
  return true;
}

void commonHeaders(httpd_req_t* request) {
  httpd_resp_set_hdr(request, "Access-Control-Allow-Origin", "*");
  httpd_resp_set_hdr(request, "Cross-Origin-Resource-Policy", "cross-origin");
  httpd_resp_set_hdr(request, "Cache-Control", "no-store");
}

esp_err_t handleCapture(httpd_req_t* request) {
  commonHeaders(request);
  if (!cameraReady) return httpd_resp_send_500(request);
  if (!psramFound()) {  // drop the stale buffered frame
    camera_fb_t* old = esp_camera_fb_get();
    if (old) esp_camera_fb_return(old);
  }
  Jpeg jpeg;
  if (!grabJpeg(jpeg)) return httpd_resp_send_500(request);
  httpd_resp_set_type(request, "image/jpeg");
  esp_err_t result = httpd_resp_send(request, (const char*)jpeg.data, jpeg.length);
  releaseJpeg(jpeg);
  return result;
}

esp_err_t handleStatus(httpd_req_t* request) {
  commonHeaders(request);
  char body[220];
  snprintf(body, sizeof(body), "{\"ok\":%s,\"resolution\":\"%s\",\"ip\":\"%s\",\"rssi\":%d,\"uptimeSec\":%lu,\"freeHeap\":%u,\"psram\":%s}",
           cameraReady ? "true" : "false", resolutionName, WiFi.localIP().toString().c_str(), WiFi.RSSI(),
           millis() / 1000, ESP.getFreeHeap(), psramFound() ? "true" : "false");
  httpd_resp_set_type(request, "application/json");
  return httpd_resp_sendstr(request, body);
}

esp_err_t handleConfig(httpd_req_t* request) {
  commonHeaders(request);
  char query[32], value[8];
  if (httpd_req_get_url_query_str(request, query, sizeof(query)) != ESP_OK ||
      httpd_query_key_value(query, "res", value, sizeof(value)) != ESP_OK || !setResolution(value)) {
    httpd_resp_set_status(request, "400 Bad Request");
    return httpd_resp_sendstr(request, "{\"error\":\"unsupported resolution\"}");
  }
  store.putString("res", resolutionName);
  return handleStatus(request);
}

esp_err_t handleStream(httpd_req_t* request) {
  commonHeaders(request);
  if (!cameraReady) return httpd_resp_send_500(request);
  esp_err_t result = httpd_resp_set_type(request, "multipart/x-mixed-replace; boundary=frame");
  char header[80];
  while (result == ESP_OK) {
    Jpeg jpeg;
    if (!grabJpeg(jpeg)) return ESP_FAIL;
    int length = snprintf(header, sizeof(header), "\r\n--frame\r\nContent-Type: image/jpeg\r\nContent-Length: %u\r\n\r\n", (unsigned)jpeg.length);
    result = httpd_resp_send_chunk(request, header, length);
    if (result == ESP_OK) result = httpd_resp_send_chunk(request, (const char*)jpeg.data, jpeg.length);
    releaseJpeg(jpeg);
    delay(40);  // about 15 fps at most; leaves time for /capture
  }
  return result;
}

void route(httpd_handle_t server, const char* uri, esp_err_t (*handler)(httpd_req_t*)) {
  httpd_uri_t entry = {};
  entry.uri = uri;
  entry.method = HTTP_GET;
  entry.handler = handler;
  httpd_register_uri_handler(server, &entry);
}

void startServers() {
  httpd_config_t config = HTTPD_DEFAULT_CONFIG();
  config.lru_purge_enable = true;
  if (httpd_start(&apiServer, &config) == ESP_OK) {
    route(apiServer, "/capture", handleCapture);
    route(apiServer, "/status", handleStatus);
    route(apiServer, "/config", handleConfig);
  }
  // The stream never returns, so it gets its own server and task.
  config.server_port = 81;
  config.ctrl_port += 1;
  if (httpd_start(&streamServer, &config) == ESP_OK) route(streamServer, "/stream", handleStream);
}

// Tells the laptop running the project where the camera is (see backend discovery.js).
void announce() {
  WiFiUDP udp;
  udp.beginPacket(WiFi.broadcastIP(), 47810);
  udp.print("AGRI?camera");
  udp.endPacket();
}

void setup() {
  Serial.begin(115200);
  delay(200);
  Serial.println("\n== Smart Agriculture camera ==");
  cameraReady = startCamera();
  store.begin("cam", false);
  if (cameraReady && softwareJpeg) {
    resolutionName = psramFound() ? "VGA" : "QVGA";
  } else if (cameraReady) {
    String saved = store.getString("res", "VGA");
    if (!setResolution(saved.c_str())) setResolution("VGA");
  }
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  startServers();
}

void loop() {
  static bool wasConnected = false;
  static uint32_t lastAttempt = 0, lastPrint = 0, lastAnnounce = 0;
  bool connected = WiFi.status() == WL_CONNECTED;
  if (connected && (!wasConnected || millis() - lastPrint > 30000)) {
    lastPrint = millis();
    Serial.printf("[camera] IP address: %s  (enter this on the website)\n", WiFi.localIP().toString().c_str());
    Serial.printf("[camera] stream: http://%s:81/stream\n", WiFi.localIP().toString().c_str());
  }
  if (connected && (!wasConnected || millis() - lastAnnounce > 10000)) {
    lastAnnounce = millis();
    announce();
  }
  wasConnected = connected;
  if (!connected && millis() - lastAttempt > 10000) {
    lastAttempt = millis();
    Serial.println("[wifi] connecting...");
    WiFi.disconnect();
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  }
  delay(200);
}
