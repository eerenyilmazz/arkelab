Pod::Spec.new do |s|
  s.name           = 'ArkelabReplies'
  s.version        = '0.1.0'
  s.summary        = 'ArkeLab Mobile agent-reply notifications'
  s.author         = 'ArkeLab'
  s.homepage       = 'https://arke.lab'
  s.license        = { :type => 'BSD-3-Clause' }
  s.platforms      = { :ios => '18.1' }
  s.source         = { :git => '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '*.swift'
  s.swift_version = '5.9'
end
