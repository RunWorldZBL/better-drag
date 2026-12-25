# Adds a simulator-only smoke test to the generated local example.
require 'xcodeproj'
require 'fileutils'

root = File.expand_path('..', __dir__)
ios = File.join(root, '.local/native/BetterDragNative/ios')
Dir.chdir(ios) do
  FileUtils.cp(File.join(root, 'tests/native/NativeSmoke.swift'), 'NativeSmoke.swift')
  path = 'BetterDragNative.xcodeproj'
  project = Xcodeproj::Project.open(path)
  app = project.targets.find { |target| target.name == 'BetterDragNative' }
  abort 'Missing example target' unless app
  name = 'NativeSmoke'
  target = project.targets.find { |item| item.name == name }
  unless target
    target = project.new_target(:ui_test_bundle, name, :ios, '16.0')
    target.add_dependency(app)
    target.add_file_references([project.main_group.new_file('NativeSmoke.swift')])
  end
  target.build_configurations.each do |config|
    config.build_settings.merge!({
      'PRODUCT_NAME' => name,
      'TEST_TARGET_NAME' => app.name,
      'GENERATE_INFOPLIST_FILE' => 'YES',
      'PRODUCT_BUNDLE_IDENTIFIER' => 'dev.betterdrag.native.ui',
      'SWIFT_VERSION' => '5.0',
      'SUPPORTED_PLATFORMS' => 'iphonesimulator'
    })
  end
  project.save
  scheme = Xcodeproj::XCScheme.new
  scheme.add_build_target(app)
  scheme.add_test_target(target)
  scheme.set_launch_target(app)
  scheme.test_action.build_configuration = 'Release'
  scheme.save_as(path, name, true)
end
