import Foundation
import Vision
import AppKit

guard CommandLine.arguments.count >= 2 else {
    print("{\"success\":false,\"error\":\"Missing image path\"}")
    exit(1)
}

let path = CommandLine.arguments[1]
guard let img = NSImage(contentsOfFile: path),
      let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
    print("{\"success\":false,\"error\":\"Cannot load image\"}")
    exit(1)
}

let handler = VNImageRequestHandler(cgImage: cg, options: [:])
let textReq = VNRecognizeTextRequest()
textReq.recognitionLevel = .accurate
textReq.usesLanguageCorrection = false
textReq.recognitionLanguages = ["en-US", "uk-UA", "ru-RU", "vi-VN"]

let barReq = VNDetectBarcodesRequest()

do {
    try handler.perform([textReq, barReq])
    var barcodes: [[String: Any]] = []
    for b in barReq.results ?? [] {
        if let payload = b.payloadStringValue {
            barcodes.append([
                "symbology": b.symbology.rawValue,
                "payload": payload
            ])
        }
    }
    var lines: [[String: Any]] = []
    let sortedObs = (textReq.results ?? []).sorted { $0.boundingBox.origin.y > $1.boundingBox.origin.y }
    for obs in sortedObs {
        if let top = obs.topCandidates(1).first {
            lines.append([
                "text": top.string,
                "x": Double(obs.boundingBox.origin.x),
                "y": Double(obs.boundingBox.origin.y),
                "confidence": Double(top.confidence)
            ])
        }
    }
    let result: [String: Any] = [
        "success": true,
        "barcodes": barcodes,
        "lines": lines
    ]
    let jsonData = try JSONSerialization.data(withJSONObject: result, options: [])
    if let jsonStr = String(data: jsonData, encoding: .utf8) {
        print(jsonStr)
    }
} catch {
    print("{\"success\":false,\"error\":\"Vision OCR failed\"}")
    exit(1)
}
