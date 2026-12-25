import { type GestureResponderEvent, View } from 'react-native'

// Compile against RN's actual types without executing native modules in Node.
export function NativeInputProbe({ report }: { report: (x: number, y: number) => void }) {
  return (
    <View
      onResponderMove={(event: GestureResponderEvent) =>
        report(event.nativeEvent.pageX, event.nativeEvent.pageY)
      }
    />
  )
}
