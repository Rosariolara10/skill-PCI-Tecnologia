const Alexa = require("ask-sdk-core")
const https = require("https")

// Importar documentos APL
const welcomeAPL = require("./apl/welcome.json")
const orderStatusAPL = require("./apl/orderStatus.json")
const orderDetailAPL = require("./apl/orderDetail.json")
const searchProductAPL = require("./apl/searchProduct.json")
const notificationsAPL = require("./apl/notifications.json")
const favoritesAPL = require("./apl/favorites.json")
const storeLocatorAPL = require("./apl/storeLocator.json")

// Función helper para verificar si el dispositivo soporta APL
function supportsAPL(handlerInput) {
  const supportedInterfaces = handlerInput.requestEnvelope.context.System.device.supportedInterfaces
  return supportedInterfaces["Alexa.Presentation.APL"]
}

// Función para mapear estados del backend a español
function mapOrderStatus(status) {
  const statusMap = {
    pending: "Pendiente",
    shipped: "Enviado",
    completed: "Completado",
    cancelled: "Cancelado",
  }
  return statusMap[status] || status
}

// Función para formatear fecha
function formatDate(dateString) {
  const date = new Date(dateString)
  return date.toLocaleDateString("es-ES", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  })
}

// Función para formatear fecha relativa (hace X tiempo)
function formatRelativeDate(dateString) {
  const date = new Date(dateString)
  const now = new Date()
  const diffInMs = now - date
  const diffInDays = Math.floor(diffInMs / (1000 * 60 * 60 * 24))
  const diffInHours = Math.floor(diffInMs / (1000 * 60 * 60))
  const diffInMinutes = Math.floor(diffInMs / (1000 * 60))

  if (diffInDays > 0) {
    return `Hace ${diffInDays} día${diffInDays > 1 ? "s" : ""}`
  } else if (diffInHours > 0) {
    return `Hace ${diffInHours} hora${diffInHours > 1 ? "s" : ""}`
  } else if (diffInMinutes > 0) {
    return `Hace ${diffInMinutes} minuto${diffInMinutes > 1 ? "s" : ""}`
  } else {
    return "Hace un momento"
  }
}

// Función para determinar el tipo de notificación
function getNotificationType(title, message) {
  const titleLower = title.toLowerCase()
  const messageLower = message.toLowerCase()

  if (titleLower.includes("stock") || titleLower.includes("agot") || messageLower.includes("stock")) {
    return "stock"
  } else if (titleLower.includes("nuevo") || titleLower.includes("disponible") || messageLower.includes("disponible")) {
    return "new_product"
  } else if (titleLower.includes("oferta") || titleLower.includes("descuento") || titleLower.includes("promoción")) {
    return "promotion"
  } else if (titleLower.includes("pedido") || messageLower.includes("pedido")) {
    return "order"
  } else {
    return "general"
  }
}

// Función para obtener color del estado
function getStatusColor(status) {
  const colorMap = {
    pending: "#FF9500",
    shipped: "#007AFF",
    completed: "#00C851",
    cancelled: "#FF4444",
  }
  return colorMap[status] || "#666666"
}

// Función para buscar productos en el backend
async function searchProducts(searchTerm) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: "pcitecnologia-pcibackend.8lskvx.easypanel.host",
      port: 443,
      path: "/products",
      method: "GET",
      headers: {
        "Content-Type": "application/json",
      },
    }

    const req = https.request(options, (res) => {
      let data = ""

      res.on("data", (chunk) => {
        data += chunk
      })

      res.on("end", () => {
        try {
          if (res.statusCode === 200) {
            const allProducts = JSON.parse(data)

            // Filtrar productos basado en el término de búsqueda
            const filteredProducts = filterProductsBySearchTerm(allProducts, searchTerm)

            resolve(filteredProducts)
          } else {
            console.error(`HTTP Error: ${res.statusCode}`)
            resolve([])
          }
        } catch (error) {
          console.error("Error parsing JSON:", error)
          resolve([])
        }
      })
    })

    req.on("error", (error) => {
      console.error("Request error:", error)
      resolve([])
    })

    req.setTimeout(5000, () => {
      console.error("Request timeout")
      req.destroy()
      resolve([])
    })

    req.end()
  })
}

// Función para filtrar productos por término de búsqueda
function filterProductsBySearchTerm(products, searchTerm) {
  if (!searchTerm || searchTerm.trim() === "") {
    // Si no hay término de búsqueda, devolver productos populares
    return products.slice(0, 6)
  }

  const term = searchTerm.toLowerCase().trim()

  // Palabras clave para diferentes categorías
  const categoryKeywords = {
    usb: ["usb", "memoria", "flash", "pendrive", "almacenamiento"],
    laptop: ["laptop", "computadora", "pc", "notebook"],
    impresora: ["impresora", "multifuncional", "tinta", "cartucho", "toner"],
    monitor: ["monitor", "pantalla", "display"],
    teclado: ["teclado", "mouse", "kit"],
    proyector: ["proyector", "videoproyector"],
    tablet: ["tablet", "ipad"],
    cable: ["cable", "hdmi", "usb", "vga", "auxiliar"],
    cargador: ["cargador", "adaptador", "fuente"],
    bateria: ["batería", "bateria", "power", "bank"],
    ssd: ["ssd", "disco", "almacenamiento"],
    ram: ["memoria", "ram", "ddr"],
    limpieza: ["alcohol", "limpieza", "toallas", "espuma"],
    software: ["office", "antivirus", "windows"],
  }

  let matchedProducts = []

  // Buscar por coincidencia exacta en el nombre
  const exactMatches = products.filter((product) => product.name.toLowerCase().includes(term))

  // Buscar por categorías
  let categoryMatches = []
  for (const [category, keywords] of Object.entries(categoryKeywords)) {
    if (keywords.some((keyword) => term.includes(keyword))) {
      categoryMatches = products.filter((product) =>
        keywords.some((keyword) => product.name.toLowerCase().includes(keyword)),
      )
      break
    }
  }

  // Combinar resultados, priorizando coincidencias exactas
  matchedProducts = [...exactMatches]

  // Agregar coincidencias de categoría que no estén ya incluidas
  categoryMatches.forEach((product) => {
    if (!matchedProducts.find((p) => p.id === product.id)) {
      matchedProducts.push(product)
    }
  })

  // Si no hay coincidencias, buscar por palabras individuales
  if (matchedProducts.length === 0) {
    const words = term.split(" ")
    matchedProducts = products.filter((product) =>
      words.some((word) => word.length > 2 && product.name.toLowerCase().includes(word)),
    )
  }

  // Si aún no hay resultados, devolver productos populares
  if (matchedProducts.length === 0) {
    matchedProducts = products.slice(0, 6)
  }

  // Limitar a máximo 8 productos y ordenar por relevancia
  return matchedProducts.slice(0, 8).sort((a, b) => {
    // Priorizar productos con stock
    if (a.stock > 0 && b.stock === 0) return -1
    if (a.stock === 0 && b.stock > 0) return 1

    // Priorizar por precio (más baratos primero para mejor experiencia)
    return Number.parseFloat(a.price) - Number.parseFloat(b.price)
  })
}

// Función para generar descripción del producto
function generateProductDescription(product) {
  const name = product.name.trim()
  const price = `$${product.price}`
  const stock = product.stock

  if (stock === 0) {
    return "Producto agotado"
  } else if (stock <= 5) {
    return `¡Últimas ${stock} unidades disponibles!`
  } else if (name.toLowerCase().includes("usb")) {
    return "Memoria USB de alta velocidad"
  } else if (name.toLowerCase().includes("laptop")) {
    return "Laptop con excelente rendimiento"
  } else if (name.toLowerCase().includes("impresora")) {
    return "Impresora de alta calidad"
  } else if (name.toLowerCase().includes("monitor")) {
    return "Monitor con excelente resolución"
  } else if (name.toLowerCase().includes("cable")) {
    return "Cable de alta calidad y durabilidad"
  } else {
    return "Producto de alta calidad disponible"
  }
}

// Función para calcular rating simulado basado en precio y stock
function calculateSimulatedRating(product) {
  const price = Number.parseFloat(product.price)
  const stock = product.stock

  // Rating base entre 4.0 y 4.9
  let rating = 4.0

  // Productos más caros tienden a tener mejor rating
  if (price > 1000) rating += 0.5
  else if (price > 500) rating += 0.3
  else if (price > 100) rating += 0.2

  // Productos con más stock tienden a ser más populares
  if (stock > 10) rating += 0.2
  else if (stock > 5) rating += 0.1

  // Asegurar que esté entre 4.0 y 4.9
  rating = Math.min(4.9, Math.max(4.0, rating))

  return rating.toFixed(1)
}

// Función para obtener pedidos del backend
async function fetchOrders(userId = 6) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: "pcitecnologia-pcibackend.8lskvx.easypanel.host",
      port: 443,
      path: `/cart/order/${userId}`,
      method: "GET",
      headers: {
        "Content-Type": "application/json",
      },
    }

    const req = https.request(options, (res) => {
      let data = ""

      res.on("data", (chunk) => {
        data += chunk
      })

      res.on("end", () => {
        try {
          if (res.statusCode === 200) {
            const orders = JSON.parse(data)
            resolve(orders)
          } else {
            console.error(`HTTP Error: ${res.statusCode}`)
            resolve([])
          }
        } catch (error) {
          console.error("Error parsing JSON:", error)
          resolve([])
        }
      })
    })

    req.on("error", (error) => {
      console.error("Request error:", error)
      resolve([])
    })

    req.setTimeout(5000, () => {
      console.error("Request timeout")
      req.destroy()
      resolve([])
    })

    req.end()
  })
}

// Función para obtener favoritos del backend
async function fetchFavorites(userId = 6) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: "pcitecnologia-pcibackend.8lskvx.easypanel.host",
      port: 443,
      path: `/cart/user/${userId}`,
      method: "GET",
      headers: {
        "Content-Type": "application/json",
      },
    }

    const req = https.request(options, (res) => {
      let data = ""

      res.on("data", (chunk) => {
        data += chunk
      })

      res.on("end", () => {
        try {
          if (res.statusCode === 200) {
            const favorites = JSON.parse(data)
            resolve(favorites)
          } else {
            console.error(`HTTP Error: ${res.statusCode}`)
            resolve([])
          }
        } catch (error) {
          console.error("Error parsing JSON:", error)
          resolve([])
        }
      })
    })

    req.on("error", (error) => {
      console.error("Request error:", error)
      resolve([])
    })

    req.setTimeout(5000, () => {
      console.error("Request timeout")
      req.destroy()
      resolve([])
    })

    req.end()
  })
}

// Nueva función para obtener notificaciones del backend
async function fetchNotifications(userId = 6) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: "pcitecnologia-pcibackend.8lskvx.easypanel.host",
      port: 443,
      path: `/cart/notification/${userId}`,
      method: "GET",
      headers: {
        "Content-Type": "application/json",
      },
    }

    const req = https.request(options, (res) => {
      let data = ""

      res.on("data", (chunk) => {
        data += chunk
      })

      res.on("end", () => {
        try {
          if (res.statusCode === 200) {
            const notifications = JSON.parse(data)
            resolve(notifications)
          } else {
            console.error(`HTTP Error: ${res.statusCode}`)
            resolve([])
          }
        } catch (error) {
          console.error("Error parsing JSON:", error)
          resolve([])
        }
      })
    })

    req.on("error", (error) => {
      console.error("Request error:", error)
      resolve([])
    })

    req.setTimeout(5000, () => {
      console.error("Request timeout")
      req.destroy()
      resolve([])
    })

    req.end()
  })
}

// Función para generar resumen CORTO de notificaciones
function generateNotificationSummary(notifications) {
  if (notifications.length === 0) {
    return "No tienes notificaciones."
  }

  let summary = `Tienes ${notifications.length} notificación${notifications.length > 1 ? "es" : ""}. `

  // Limitar a las primeras 3 notificaciones
  const notificationsToRead = notifications.slice(0, 3)

  notificationsToRead.forEach((notification, index) => {
    const notificationType = getNotificationType(notification.title, notification.message)

    summary += `${index + 1}: `

    // Tipo muy resumido
    switch (notificationType) {
      case "stock":
        summary += "Stock bajo. "
        break
      case "new_product":
        summary += "Nuevo producto. "
        break
      case "promotion":
        summary += "Oferta. "
        break
      case "order":
        summary += "Pedido actualizado. "
        break
      default:
        summary += "Notificación. "
    }

    // Solo el título, sin mensaje completo
    summary += `${notification.title}. `

    // Solo precio si hay producto
    if (notification.product) {
      summary += `${notification.product.price} pesos. `
    }

    // Pausa corta entre notificaciones
    if (index < notificationsToRead.length - 1) {
      summary += " "
    }
  })

  return summary
}

// Función para generar resumen CORTO de favoritos
function generateFavoritesSummary(favorites) {
  if (favorites.length === 0) {
    return "No tienes favoritos guardados."
  }

  let summary = `Tienes ${favorites.length} favorito${favorites.length > 1 ? "s" : ""}. `

  // Limitar a los primeros 3 favoritos
  const favoritesToRead = favorites.slice(0, 3)

  favoritesToRead.forEach((favorite, index) => {
    // Obtener nombre corto del producto
    const productName = favorite.productName.trim().split(' ').slice(0, 3).join(' ')
    
    summary += `${index + 1}: ${productName}, ${favorite.price} pesos. `

    // Pausa corta entre favoritos
    if (index < favoritesToRead.length - 1) {
      summary += " "
    }
  })

  // Si hay más favoritos, mencionarlo brevemente
  if (favorites.length > 3) {
    const remaining = favorites.length - 3
    summary += `Y ${remaining} más.`
  }

  return summary
}

// Handler para eventos de usuario
const UserEventHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope) === "Alexa.Presentation.APL.UserEvent"
  },
  handle(handlerInput) {
    const userEventRequest = handlerInput.requestEnvelope.request
    const action = userEventRequest.arguments[0]
    const orderId = userEventRequest.arguments[1] // Para el detalle del pedido

    console.log("User Event:", action, orderId)

    if (!supportsAPL(handlerInput)) {
      return handlerInput.responseBuilder.speak("Lo siento, esta función requiere una pantalla.").getResponse()
    }

    switch (action) {
      case "showOrders":
        return showOrdersView(handlerInput)
      case "showOrderDetail":
        return showOrderDetailView(handlerInput, orderId)
      case "showSearch":
        return showSearchView(handlerInput)
      case "showNotifications":
        return showNotificationsView(handlerInput)
      case "showFavorites":
        return showFavoritesView(handlerInput)
      case "showStores":
        return showStoresView(handlerInput)
      case "openStore":
        return openStoreLocation(handlerInput, userEventRequest.arguments[1])
      case "goBack":
        return goBackToWelcome(handlerInput)
      case "goHome":
        return goBackToWelcome(handlerInput)
      default:
        return handlerInput.responseBuilder.speak("Acción no reconocida.").getResponse()
    }
  },
}

// Nueva función para manejar la apertura de tiendas
function openStoreLocation(handlerInput, storeId) {
  const storeInfo = {
    "pci-centro": {
      name: "PCI Centro",
      coordinates: "21.1417365,-98.4200389",
      address: "Centro de Huejutla De Reyes, Hidalgo",
    },
    "pci-centro-2": {
      name: "PCI Centro 2",
      coordinates: "21.142845,-98.4198247",
      address: "Centro de Huejutla De Reyes, Hidalgo",
    },
  }

  const store = storeInfo[storeId]
  if (!store) {
    return handlerInput.responseBuilder.speak("Lo siento, no encontré información de esa tienda.").getResponse()
  }

  const speakOutput = `Para llegar a ${store.name}, puedes usar las coordenadas ${store.coordinates} en tu aplicación de mapas favorita, o buscar "${store.name} Huejutla De Reyes" en Google Maps.`

  // También podemos intentar usar el intent de navegación de Alexa
  return handlerInput.responseBuilder.speak(speakOutput).withShouldEndSession(false).getResponse()
}

// Nueva función para mostrar el detalle del pedido
async function showOrderDetailView(handlerInput, orderId) {
  const speakOutput = `Aquí están los detalles del pedido ${orderId}.`

  try {
    const orders = await fetchOrders()
    const specificOrder = orders.find((order) => order.orderId.toString() === orderId)

    if (!specificOrder) {
      return handlerInput.responseBuilder
        .speak(`No encontré el pedido ${orderId}. Te muestro tus pedidos recientes.`)
        .addDirective({
          type: "Alexa.Presentation.APL.RenderDocument",
          document: orderStatusAPL.document,
          datasources: {
            orderData: {
              orders: orders.slice(0, 5).map((order) => ({
                id: order.orderId.toString(),
                status: mapOrderStatus(order.status),
                statusColor: getStatusColor(order.status),
                date: formatDate(order.createdAt),
                totalAmount: `$${order.totalAmount}`,
              })),
            },
          },
        })
        .getResponse()
    }

    // Calcular subtotales para cada producto
    const itemsWithSubtotal = specificOrder.items.map((item) => ({
      name: item.productName,
      price: `$${item.price}`,
      quantity: item.quantity,
      subtotal: (Number.parseFloat(item.price) * item.quantity).toFixed(2),
      image: item.imageUrl && item.imageUrl.length > 0 ? item.imageUrl[0] : "https://via.placeholder.com/200x200",
    }))

    const orderDetail = {
      orderId: specificOrder.orderId.toString(),
      status: mapOrderStatus(specificOrder.status),
      statusColor: getStatusColor(specificOrder.status),
      totalAmount: `$${specificOrder.totalAmount}`,
      date: formatDate(specificOrder.createdAt),
      itemCount: specificOrder.items.length,
      shippingAddress: {
        street: specificOrder.shippingAddress.calle,
        neighborhood: specificOrder.shippingAddress.colonia,
        city: specificOrder.shippingAddress.municipio,
        state: specificOrder.shippingAddress.estado,
        postalCode: specificOrder.shippingAddress.codigo_postal,
        references: specificOrder.shippingAddress.referencias,
      },
      items: itemsWithSubtotal,
    }

    return handlerInput.responseBuilder
      .speak(speakOutput)
      .addDirective({
        type: "Alexa.Presentation.APL.RenderDocument",
        document: orderDetailAPL.document,
        datasources: {
          orderDetail: orderDetail,
        },
      })
      .getResponse()
  } catch (error) {
    console.error("Error in showOrderDetailView:", error)
    return handlerInput.responseBuilder
      .speak("Lo siento, hubo un problema al obtener los detalles del pedido.")
      .getResponse()
  }
}

// Funciones helper actualizadas
async function showOrdersView(handlerInput) {
  const speakOutput = "Aquí tienes el resumen de tus pedidos recientes."

  try {
    const orders = await fetchOrders()

    if (orders.length === 0) {
      return handlerInput.responseBuilder.speak("No tienes pedidos registrados en este momento.").getResponse()
    }

    // Transformar datos para el APL
    const transformedOrders = orders.map((order) => ({
      id: order.orderId.toString(),
      status: mapOrderStatus(order.status),
      statusColor: getStatusColor(order.status),
      date: formatDate(order.createdAt),
      totalAmount: `$${order.totalAmount}`,
      shippingAddress: `${order.shippingAddress.calle}, ${order.shippingAddress.colonia}, ${order.shippingAddress.municipio}, ${order.shippingAddress.estado}`,
      items: order.items.map((item) => ({
        name: item.productName,
        price: `$${item.price}`,
        quantity: item.quantity,
        image: item.imageUrl && item.imageUrl.length > 0 ? item.imageUrl[0] : "https://via.placeholder.com/200x200",
      })),
    }))

    const orderData = {
      orders: transformedOrders,
    }

    return handlerInput.responseBuilder
      .speak(speakOutput)
      .addDirective({
        type: "Alexa.Presentation.APL.RenderDocument",
        document: orderStatusAPL.document,
        datasources: {
          orderData: orderData,
        },
      })
      .getResponse()
  } catch (error) {
    console.error("Error in showOrdersView:", error)
    return handlerInput.responseBuilder
      .speak("Lo siento, hubo un problema al obtener tus pedidos. Intenta de nuevo más tarde.")
      .getResponse()
  }
}

// Actualizar la función showSearchView para usar datos reales
async function showSearchView(handlerInput, searchTerm = "") {
  try {
    const products = await searchProducts(searchTerm)

    let speakOutput
    if (searchTerm && searchTerm.trim() !== "") {
      speakOutput = `Encontré ${products.length} productos para "${searchTerm}".`
    } else {
      speakOutput = "Aquí tienes algunos productos populares. ¿Qué estás buscando?"
    }

    if (products.length === 0) {
      speakOutput = `No encontré productos para "${searchTerm}". Te muestro algunos productos populares.`
    }

    // Transformar datos del backend para el APL
    const transformedProducts = products.map((product) => ({
      id: product.id,
      name: product.name.trim(),
      price: `$${product.price}`,
      rating: calculateSimulatedRating(product),
      image:
        product.image_url && product.image_url.length > 0
          ? product.image_url[0]
          : "https://via.placeholder.com/200x200",
      description: generateProductDescription(product),
      stock: product.stock,
      inStock: product.stock > 0,
    }))

    const productData = {
      searchTerm: searchTerm || "productos populares",
      products: transformedProducts,
    }

    return handlerInput.responseBuilder
      .speak(speakOutput)
      .reprompt("¿Qué producto te gustaría buscar?")
      .addDirective({
        type: "Alexa.Presentation.APL.RenderDocument",
        document: searchProductAPL.document,
        datasources: {
          productData: productData,
        },
      })
      .getResponse()
  } catch (error) {
    console.error("Error in showSearchView:", error)
    return handlerInput.responseBuilder
      .speak("Lo siento, hubo un problema al buscar productos. Intenta de nuevo más tarde.")
      .getResponse()
  }
}

// Actualizar el NotificationIntentHandler para resumen CORTO
const NotificationIntentHandler = {
  canHandle(handlerInput) {
    return (
      Alexa.getRequestType(handlerInput.requestEnvelope) === "IntentRequest" &&
      Alexa.getIntentName(handlerInput.requestEnvelope) === "NotificationIntent"
    )
  },
  async handle(handlerInput) {
    try {
      const notifications = await fetchNotifications()

      if (notifications.length === 0) {
        return handlerInput.responseBuilder.speak("No tienes notificaciones en este momento.").getResponse()
      }

      // Generar resumen CORTO
      const speakOutput = generateNotificationSummary(notifications)

      // Transformar datos del backend para el APL
      const transformedNotifications = notifications.map((notification) => {
        const notificationType = getNotificationType(notification.title, notification.message)

        return {
          id: notification.id,
          title: notification.title,
          message: notification.message,
          time: formatRelativeDate(notification.createdAt),
          type: notificationType,
          isRead: notification.isRead,
          priority: notification.isRead ? "low" : "high",
          product: notification.product
            ? {
                id: notification.product.id,
                name: notification.product.name.trim(),
                price: `$${notification.product.price}`,
                stock: notification.product.stock,
                image:
                  notification.product.image_url && notification.product.image_url.length > 0
                    ? notification.product.image_url[0]
                    : "https://via.placeholder.com/200x200",
              }
            : null,
        }
      })

      const notificationData = {
        notifications: transformedNotifications,
      }

      if (supportsAPL(handlerInput)) {
        return handlerInput.responseBuilder
          .speak(speakOutput)
          .addDirective({
            type: "Alexa.Presentation.APL.RenderDocument",
            document: notificationsAPL.document,
            datasources: {
              notificationData: notificationData,
            },
          })
          .getResponse()
      }

      return handlerInput.responseBuilder.speak(speakOutput).getResponse()
    } catch (error) {
      console.error("Error in NotificationIntentHandler:", error)
      return handlerInput.responseBuilder
        .speak("Lo siento, hubo un problema al obtener tus notificaciones.")
        .getResponse()
    }
  },
}

// Actualizar la función showNotificationsView para usar datos reales
async function showNotificationsView(handlerInput) {
  try {
    const notifications = await fetchNotifications()

    if (notifications.length === 0) {
      return handlerInput.responseBuilder.speak("No tienes notificaciones en este momento.").getResponse()
    }

    const speakOutput = `Tienes ${notifications.length} notificación${notifications.length > 1 ? "es" : ""} nueva${notifications.length > 1 ? "s" : ""}.`

    // Transformar datos del backend para el APL
    const transformedNotifications = notifications.map((notification) => {
      const notificationType = getNotificationType(notification.title, notification.message)

      return {
        id: notification.id,
        title: notification.title,
        message: notification.message,
        time: formatRelativeDate(notification.createdAt),
        type: notificationType,
        isRead: notification.isRead,
        priority: notification.isRead ? "low" : "high",
        product: notification.product
          ? {
              id: notification.product.id,
              name: notification.product.name.trim(),
              price: `$${notification.product.price}`,
              stock: notification.product.stock,
              image:
                notification.product.image_url && notification.product.image_url.length > 0
                  ? notification.product.image_url[0]
                  : "https://via.placeholder.com/200x200",
            }
          : null,
      }
    })

    const notificationData = {
      notifications: transformedNotifications,
    }

    return handlerInput.responseBuilder
      .speak(speakOutput)
      .addDirective({
        type: "Alexa.Presentation.APL.RenderDocument",
        document: notificationsAPL.document,
        datasources: {
          notificationData: notificationData,
        },
      })
      .getResponse()
  } catch (error) {
    console.error("Error in showNotificationsView:", error)
    return handlerInput.responseBuilder
      .speak("Lo siento, hubo un problema al obtener tus notificaciones. Intenta de nuevo más tarde.")
      .getResponse()
  }
}

// Actualizar el FavoritesIntentHandler para resumen CORTO
const FavoritesIntentHandler = {
  canHandle(handlerInput) {
    return (
      Alexa.getRequestType(handlerInput.requestEnvelope) === "IntentRequest" &&
      Alexa.getIntentName(handlerInput.requestEnvelope) === "FavoritesIntent"
    )
  },
  async handle(handlerInput) {
    try {
      const favorites = await fetchFavorites()

      if (favorites.length === 0) {
        return handlerInput.responseBuilder
          .speak("No tienes productos favoritos guardados en este momento.")
          .getResponse()
      }

      // Generar resumen CORTO
      const speakOutput = generateFavoritesSummary(favorites)

      // Transformar datos del backend para el APL
      const transformedFavorites = favorites.map((product) => ({
        productId: product.productId,
        name: product.productName.trim(),
        price: `$${product.price}`,
        originalPrice: `$${product.price}`,
        discount: "0%",
        image:
          product.imageUrl && product.imageUrl.length > 0 ? product.imageUrl[0] : "https://via.placeholder.com/200x200",
        inStock: true,
      }))

      const favoritesData = {
        favorites: transformedFavorites,
      }

      if (supportsAPL(handlerInput)) {
        return handlerInput.responseBuilder
          .speak(speakOutput)
          .addDirective({
            type: "Alexa.Presentation.APL.RenderDocument",
            document: favoritesAPL.document,
            datasources: {
              favoritesData: favoritesData,
            },
          })
          .getResponse()
      }

      return handlerInput.responseBuilder.speak(speakOutput).getResponse()
    } catch (error) {
      console.error("Error in FavoritesIntentHandler:", error)
      return handlerInput.responseBuilder
        .speak("Lo siento, hubo un problema al obtener tus productos favoritos.")
        .getResponse()
    }
  },
}

// Actualizar la función showFavoritesView para usar datos reales
async function showFavoritesView(handlerInput) {
  const speakOutput = "Aquí están tus productos favoritos guardados."

  try {
    const favorites = await fetchFavorites()

    if (favorites.length === 0) {
      return handlerInput.responseBuilder
        .speak("No tienes productos favoritos guardados en este momento.")
        .getResponse()
    }

    // Transformar datos del backend para el APL
    const transformedFavorites = favorites.map((product) => ({
      productId: product.productId,
      name: product.productName.trim(), // Limpiar espacios y saltos de línea
      price: `$${product.price}`,
      originalPrice: `$${product.price}`, // Como no hay descuentos en el API, usamos el mismo precio
      discount: "0%", // Sin descuentos por defecto
      image:
        product.imageUrl && product.imageUrl.length > 0 ? product.imageUrl[0] : "https://via.placeholder.com/200x200",
      inStock: true, // Asumimos que están en stock por defecto
    }))

    const favoritesData = {
      favorites: transformedFavorites,
    }

    return handlerInput.responseBuilder
      .speak(speakOutput)
      .addDirective({
        type: "Alexa.Presentation.APL.RenderDocument",
        document: favoritesAPL.document,
        datasources: {
          favoritesData: favoritesData,
        },
      })
      .getResponse()
  } catch (error) {
    console.error("Error in showFavoritesView:", error)
    return handlerInput.responseBuilder
      .speak("Lo siento, hubo un problema al obtener tus productos favoritos. Intenta de nuevo más tarde.")
      .getResponse()
  }
}

// Actualizar la función showStoresView para usar las tiendas reales de PCI
function showStoresView(handlerInput) {
  const speakOutput = "Encontré 2 tiendas PCI Tecnología cerca de ti."
  const storeData = {
    stores: [
      {
        id: "pci-centro",
        name: "PCI Centro",
        address: "Centro de Huejutla De Reyes, Hidalgo",
        distance: "Calculando...",
        hours: "Lun-Vie: 9:00 AM - 7:00 PM, Sáb: 9:00 AM - 5:00 PM",
        phone: "Contactar tienda",
        coordinates: "21.1417365,-98.4200389",
        mapsUrl:
          "https://www.google.com.mx/maps/dir/?api=1&destination=21.1417365,-98.4200389&destination_place_id=ChIJt4eVHfUdQIYRzgOCdVOqiEE&travelmode=driving",
        services: ["Retiro en tienda", "Servicio técnico", "Devoluciones", "Asesoría especializada"],
      },
      {
        id: "pci-centro-2",
        name: "PCI Centro 2",
        address: "Centro de Huejutla De Reyes, Hidalgo",
        distance: "Calculando...",
        hours: "Lun-Vie: 9:00 AM - 7:00 PM, Sáb: 9:00 AM - 5:00 PM",
        phone: "Contactar tienda",
        coordinates: "21.142845,-98.4198247",
        mapsUrl:
          "https://www.google.com.mx/maps/dir/?api=1&destination=21.142845,-98.4198247&destination_place_id=ChIJTQAAAAAAAAAAAAAAAAAAAQ&travelmode=driving",
        services: ["Retiro en tienda", "Servicio técnico", "Instalación", "Soporte técnico"],
      },
    ],
  }

  return handlerInput.responseBuilder
    .speak(speakOutput)
    .addDirective({
      type: "Alexa.Presentation.APL.RenderDocument",
      document: storeLocatorAPL.document,
      datasources: {
        storeData: storeData,
      },
    })
    .getResponse()
}

function goBackToWelcome(handlerInput) {
  const speakOutput = "Regresando al menú principal."

  return handlerInput.responseBuilder
    .speak(speakOutput)
    .addDirective({
      type: "Alexa.Presentation.APL.RenderDocument",
      document: welcomeAPL.document,
      datasources: {},
    })
    .getResponse()
}

const LaunchRequestHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope) === "LaunchRequest"
  },
  handle(handlerInput) {
    const speakOutput =
      "Bienvenido a tu asistente de compras. Puedes revisar tus pedidos, buscar productos, ver notificaciones, consultar favoritos o encontrar tiendas. ¿Qué te gustaría hacer?"

    if (supportsAPL(handlerInput)) {
      return handlerInput.responseBuilder
        .speak(speakOutput)
        .reprompt(speakOutput)
        .addDirective({
          type: "Alexa.Presentation.APL.RenderDocument",
          document: welcomeAPL.document,
          datasources: {},
        })
        .getResponse()
    }

    return handlerInput.responseBuilder.speak(speakOutput).reprompt(speakOutput).getResponse()
  },
}

const CheckOrderStatusIntentHandler = {
  canHandle(handlerInput) {
    return (
      Alexa.getRequestType(handlerInput.requestEnvelope) === "IntentRequest" &&
      Alexa.getIntentName(handlerInput.requestEnvelope) === "CheckOrderStatusIntent"
    )
  },
  async handle(handlerInput) {
    const slots = handlerInput.requestEnvelope.request.intent.slots
    const orderId = slots.order_id ? slots.order_id.value : null

    try {
      const orders = await fetchOrders()

      if (orders.length === 0) {
        return handlerInput.responseBuilder.speak("No tienes pedidos registrados en este momento.").getResponse()
      }

      let speakOutput
      let orderData

      if (orderId) {
        const specificOrder = orders.find((order) => order.orderId.toString() === orderId)
        if (specificOrder) {
          speakOutput = `El estado de tu pedido ${orderId} es: ${mapOrderStatus(specificOrder.status)}.`
          // Mostrar vista de detalle para pedido específico
          return showOrderDetailView(handlerInput, orderId)
        } else {
          speakOutput = `No encontré el pedido ${orderId}. Te muestro tus pedidos recientes.`
          orderData = {
            orders: orders.slice(0, 5).map((order) => ({
              id: order.orderId.toString(),
              status: mapOrderStatus(order.status),
              statusColor: getStatusColor(order.status),
              date: formatDate(order.createdAt),
              totalAmount: `$${order.totalAmount}`,
            })),
          }
        }
      } else {
        speakOutput = "Aquí tienes el resumen de tus pedidos recientes."
        orderData = {
          orders: orders.slice(0, 5).map((order) => ({
            id: order.orderId.toString(),
            status: mapOrderStatus(order.status),
            statusColor: getStatusColor(order.status),
            date: formatDate(order.createdAt),
            totalAmount: `$${order.totalAmount}`,
          })),
        }
      }

      if (supportsAPL(handlerInput)) {
        return handlerInput.responseBuilder
          .speak(speakOutput)
          .addDirective({
            type: "Alexa.Presentation.APL.RenderDocument",
            document: orderStatusAPL.document,
            datasources: {
              orderData: orderData,
            },
          })
          .getResponse()
      }

      return handlerInput.responseBuilder.speak(speakOutput).getResponse()
    } catch (error) {
      console.error("Error in CheckOrderStatusIntentHandler:", error)
      return handlerInput.responseBuilder
        .speak("Lo siento, hubo un problema al obtener tus pedidos. Intenta de nuevo más tarde.")
        .getResponse()
    }
  },
}

// Actualizar el SearchProductIntentHandler para usar la nueva función
const SearchProductIntentHandler = {
  canHandle(handlerInput) {
    return (
      Alexa.getRequestType(handlerInput.requestEnvelope) === "IntentRequest" &&
      Alexa.getIntentName(handlerInput.requestEnvelope) === "SearchProductIntent"
    )
  },
  async handle(handlerInput) {
    const slots = handlerInput.requestEnvelope.request.intent.slots
    const productType = slots.product_type ? slots.product_type.value : ""

    try {
      const products = await searchProducts(productType)

      let speakOutput
      if (productType && productType.trim() !== "") {
        speakOutput = `Encontré ${products.length} productos relacionados con ${productType}.`
      } else {
        speakOutput = "Te muestro algunos productos populares. ¿Qué estás buscando específicamente?"
      }

      if (products.length === 0) {
        speakOutput = `No encontré productos para "${productType}". Te muestro algunos productos populares.`
      }

      // Transformar datos del backend para el APL
      const transformedProducts = products.map((product) => ({
        id: product.id,
        name: product.name.trim(),
        price: `$${product.price}`,
        rating: calculateSimulatedRating(product),
        image:
          product.image_url && product.image_url.length > 0
            ? product.image_url[0]
            : "https://via.placeholder.com/200x200",
        description: generateProductDescription(product),
        stock: product.stock,
        inStock: product.stock > 0,
      }))

      const productData = {
        searchTerm: productType || "productos populares",
        products: transformedProducts,
      }

      if (supportsAPL(handlerInput)) {
        return handlerInput.responseBuilder
          .speak(speakOutput)
          .addDirective({
            type: "Alexa.Presentation.APL.RenderDocument",
            document: searchProductAPL.document,
            datasources: {
              productData: productData,
            },
          })
          .getResponse()
      }

      return handlerInput.responseBuilder.speak(speakOutput).getResponse()
    } catch (error) {
      console.error("Error in SearchProductIntentHandler:", error)
      return handlerInput.responseBuilder
        .speak("Lo siento, hubo un problema al buscar productos. Intenta de nuevo más tarde.")
        .getResponse()
    }
  },
}

// Actualizar el StoreLocatorIntentHandler para usar las tiendas reales
const StoreLocatorIntentHandler = {
  canHandle(handlerInput) {
    return (
      Alexa.getRequestType(handlerInput.requestEnvelope) === "IntentRequest" &&
      Alexa.getIntentName(handlerInput.requestEnvelope) === "StoreLocatorIntent"
    )
  },
  handle(handlerInput) {
    const speakOutput =
      "Encontré 2 tiendas PCI Tecnología en el centro de Tampico. Ambas ofrecen servicio técnico y retiro en tienda."

    const storeData = {
      stores: [
        {
          id: "pci-centro",
          name: "PCI Centro",
          address: "Centro de Huejutla De Reyes, Hidalgo",
          distance: "Calculando...",
          hours: "Lun-Vie: 9:00 AM - 7:00 PM, Sáb: 9:00 AM - 5:00 PM",
          phone: "Contactar tienda",
          coordinates: "21.1417365,-98.4200389",
          mapsUrl:
            "https://www.google.com.mx/maps/dir/?api=1&destination=21.1417365,-98.4200389&destination_place_id=ChIJt4eVHfUdQIYRzgOCdVOqiEE&travelmode=driving",
          services: ["Retiro en tienda", "Servicio técnico", "Devoluciones", "Asesoría especializada"],
        },
        {
          id: "pci-centro-2",
          name: "PCI Centro 2",
          address: "Centro de Huejutla De Reyes, Hidalgo",
          distance: "Calculando...",
          hours: "Lun-Vie: 9:00 AM - 7:00 PM, Sáb: 9:00 AM - 5:00 PM",
          phone: "Contactar tienda",
          coordinates: "21.142845,-98.4198247",
          mapsUrl:
            "https://www.google.com.mx/maps/dir/?api=1&destination=21.142845,-98.4198247&destination_place_id=ChIJTQAAAAAAAAAAAAAAAAAAAQ&travelmode=driving",
          services: ["Retiro en tienda", "Servicio técnico", "Instalación", "Soporte técnico"],
        },
      ],
    }

    if (supportsAPL(handlerInput)) {
      return handlerInput.responseBuilder
        .speak(speakOutput)
        .addDirective({
          type: "Alexa.Presentation.APL.RenderDocument",
          document: storeLocatorAPL.document,
          datasources: {
            storeData: storeData,
          },
        })
        .getResponse()
    }

    return handlerInput.responseBuilder.speak(speakOutput).getResponse()
  },
}

const HelpIntentHandler = {
  canHandle(handlerInput) {
    return (
      Alexa.getRequestType(handlerInput.requestEnvelope) === "IntentRequest" &&
      Alexa.getIntentName(handlerInput.requestEnvelope) === "AMAZON.HelpIntent"
    )
  },
  handle(handlerInput) {
    const speakOutput =
      "Puedo ayudarte a revisar tus pedidos, buscar productos, ver notificaciones, consultar favoritos o encontrar tiendas. ¿Qué necesitas?"

    return handlerInput.responseBuilder.speak(speakOutput).reprompt(speakOutput).getResponse()
  },
}

const CancelAndStopIntentHandler = {
  canHandle(handlerInput) {
    return (
      Alexa.getRequestType(handlerInput.requestEnvelope) === "IntentRequest" &&
      (Alexa.getIntentName(handlerInput.requestEnvelope) === "AMAZON.CancelIntent" ||
        Alexa.getIntentName(handlerInput.requestEnvelope) === "AMAZON.StopIntent")
    )
  },
  handle(handlerInput) {
    const speakOutput = "¡Hasta luego!"

    return handlerInput.responseBuilder.speak(speakOutput).getResponse()
  },
}

const FallbackIntentHandler = {
  canHandle(handlerInput) {
    return (
      Alexa.getRequestType(handlerInput.requestEnvelope) === "IntentRequest" &&
      Alexa.getIntentName(handlerInput.requestEnvelope) === "AMAZON.FallbackIntent"
    )
  },
  handle(handlerInput) {
    const speakOutput =
      "Lo siento, no entendí eso. Puedes pedirme que revise tus pedidos, busque productos, vea notificaciones, consulte favoritos o encuentre tiendas."

    return handlerInput.responseBuilder.speak(speakOutput).reprompt(speakOutput).getResponse()
  },
}

const SessionEndedRequestHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope) === "SessionEndedRequest"
  },
  handle(handlerInput) {
    console.log(`~~~~ Session ended: ${JSON.stringify(handlerInput.requestEnvelope)}`)
    return handlerInput.responseBuilder.getResponse()
  },
}

const IntentReflectorHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope) === "IntentRequest"
  },
  handle(handlerInput) {
    const intentName = Alexa.getIntentName(handlerInput.requestEnvelope)
    const speakOutput = `Activaste ${intentName}`

    return handlerInput.responseBuilder.speak(speakOutput).getResponse()
  },
}

const ErrorHandler = {
  canHandle() {
    return true
  },
  handle(handlerInput, error) {
    const speakOutput = "Lo siento, tuve problemas para hacer lo que pediste. Por favor intenta de nuevo."
    console.log(`~~~~ Error handled: ${JSON.stringify(error)}`)

    return handlerInput.responseBuilder.speak(speakOutput).reprompt(speakOutput).getResponse()
  },
}

exports.handler = Alexa.SkillBuilders.custom()
  .addRequestHandlers(
    LaunchRequestHandler,
    UserEventHandler,
    CheckOrderStatusIntentHandler,
    SearchProductIntentHandler,
    NotificationIntentHandler,
    FavoritesIntentHandler,
    StoreLocatorIntentHandler,
    HelpIntentHandler,
    CancelAndStopIntentHandler,
    FallbackIntentHandler,
    SessionEndedRequestHandler,
    IntentReflectorHandler,
  )
  .addErrorHandlers(ErrorHandler)
  .withCustomUserAgent("shopping-assistant/v1.0")
  .lambda()
