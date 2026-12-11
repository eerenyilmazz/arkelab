Pod::Spec.new do |s|
  s.name           = 'ArkelabTailnet'
  s.version        = '0.1.0'
  s.summary        = 'ArkeLab Mobile embedded Tailscale node'
  s.author         = 'ArkeLab'
  s.homepage       = 'https://arke.lab'
  s.license        = { :type => 'BSD-3-Clause' }
  s.platforms      = { :ios => '18.1' }
  s.source         = { :git => '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  # Built by scripts/build-tailscalekit.sh (Tailscale's libtailscale, BSD-3-Clause).
  s.vendored_frameworks = 'TailscaleKit.xcframework'
  s.source_files = '*.swift'
  s.swift_version = '5.9'
end
